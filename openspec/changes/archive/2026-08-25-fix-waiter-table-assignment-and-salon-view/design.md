## Context

La API `/api/salon` actualmente oculta al mesero cualquier mesa cuyo `assigned_waiter_id` no sea su usuario. La asignación existente está implementada en una ruta administrativa, mientras que activación y checkout ya reciben roles de administrador y mesero y aplican comprobaciones distintas sobre la propiedad de la mesa o sesión.

## Goals / Non-Goals

**Goals:**

- Separar visibilidad del salón de autorización de acciones.
- Añadir una operación de autoasignación segura y transaccional.
- Mantener sincronizados la mesa, la sesión y el mesero responsable.
- Hacer explícitas en la UI las acciones que el mesero puede ejecutar.

**Non-Goals:**

- Permitir que un mesero reasigne o libere mesas de otro mesero.
- Cambiar la autenticación, los roles o el modelo de restaurantes.
- Rediseñar los pedidos o el flujo de cocina.

## Decisions

### 1. La lectura devuelve todas las mesas, las acciones autorizan por separado

La consulta del salón devolverá todas las mesas del restaurante y sus pedidos activos. La UI mostrará estado y asignación para que el mesero pueda decidir qué mesa tomar, pero cada mutación validará la propiedad en servidor. Esto evita usar un filtro de lectura como sustituto de autorización y permite que el mesero vea el estado real del salón.

### 2. Autoasignación atómica con bloqueo de fila

Se añadirá una ruta específica de autoasignación para meseros. La operación bloqueará la mesa, comprobará que pertenece al restaurante y que `assigned_waiter_id` es nulo o ya es el solicitante, actualizará la mesa y, si hay sesión activa, actualizará también `sessions.waiter_id`. Se elige una ruta específica frente a ampliar el PATCH administrativo para no mezclar administración delegada con autoasignación.

### 3. Agrupación de mesas

Si la mesa forma parte de una sesión agrupada, la asignación se aplicará al conjunto de mesas de esa sesión y actualizará una sola responsabilidad de sesión. La UI mostrará el grupo y evitará permitir una asignación parcial que deje propietarios inconsistentes.

### 4. UI por estado y propiedad

El panel mostrará todas las mesas con etiquetas de estado. Las mesas sin asignar mostrarán `Asignarme`; las propias mostrarán activar, pedidos, entrega y liberar según estado; las de otro mesero mostrarán solo lectura. Los pedidos se mostrarán dentro de una sección expandible o tarjeta claramente asociada a la mesa.

## Risks / Trade-offs

- [Riesgo] Dos meseros intentan tomar la misma mesa → Bloqueo transaccional y condición de asignación nula; uno recibe conflicto y no se modifica su estado.
- [Riesgo] Mesa ocupada con varias mesas agrupadas queda parcialmente asignada → Actualizar el conjunto de la sesión dentro de la misma transacción y probar grupos.
- [Riesgo] Mostrar pedidos de mesas de otro mesero expone información operativa no deseada → Mantener filtro estricto por restaurante y definir en la API solo los campos necesarios; las mutaciones seguirán restringidas al propietario.
- [Riesgo] El polling del panel pisa una asignación recién hecha → Recargar después de mutar y mostrar el error del servidor si la mesa cambió mientras tanto.

## Migration Plan

No se requiere una migración de esquema. Se desplegarán primero la consulta ampliada y la ruta transaccional, después la UI y sus pruebas. La reversión consiste en retirar la acción de autoasignación y restaurar el filtro anterior de lectura, sin modificar datos históricos.
