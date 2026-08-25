## Context

La operación administrativa tiene tres proyecciones independientes: Resumen General, Operación y Reservas e Historial. El reset actual está pensado para desarrollo, el formulario de reservas está escondido detrás de la selección de mesas y las consultas de pedidos no comparten una proyección única de sesión activa.

## Goals

- Mantener una sola fuente de verdad para el tablero operativo: restaurante → sesión activa → grupo de mesas → pedidos.
- Separar métricas de detalle operativo.
- Hacer que el ciclo de reserva sea visible y accionable desde una sola pantalla.
- Proteger el reset con autorización de plataforma y transacción completa.

## Non-goals

- No borrar ni modificar el menú, mesas, grupos, staff, configuración ni códigos QR del restaurante.
- No permitir que cocina gestione reservas.
- No cerrar automáticamente una sesión anterior para resolver un conflicto de reserva.

## Approach

### Reset

La API de reset se protegerá con una autorización explícita de administrador de plataforma y restaurante seleccionado. El servidor resolverá el alcance por `restaurantId`, bloqueará las entidades operativas necesarias y ejecutará borrados en orden de dependencias dentro de una transacción. Al final, todas las mesas del restaurante quedarán disponibles. El endpoint no dependerá de `NODE_ENV` ni de una variable de desarrollo.

### Shared operational projection

Se definirá una consulta/proyección compartida que parta de sesiones activas y agrupe sus mesas por `current_session_id`. Los pedidos se agregan por sesión y se renderizan una vez por grupo. Resumen General consumirá solo agregados; Operación y Reservas consumirá el detalle. Los pedidos sin sesión activa no se incluyen.

### Reservation lifecycle

La reserva tendrá código exclusivo, estado, llegada, cancelación/no presentación y configuración general de apertura anticipada y tolerancia posterior. El cliente solo podrá usar el código con el QR de una mesa vinculada y dentro de la ventana calculada. Un proceso de evaluación al consultar/pollear el tablero marcará no-presentadas vencidas y generará advertencias para reservas que entraron en ventana con mesas ocupadas. La liberación automática será idempotente.

La vista de reservas tendrá un botón visible «Nueva reserva», formulario en pasos simples, edición inline o modal y acciones según rol. Crear una reserva podrá seleccionar mesas aunque estén ocupadas en el momento si el horario futuro no se solapa.

### Credential separation and reservation access

El código exclusivo de reserva y el código de acceso de sesión serán credenciales distintas. El código de reserva solo validará la combinación restaurante → QR de mesa vinculada → reserva → ventana horaria; no se copiará a `tables.access_code`, `sessions.code` ni a otro secreto de sesión. Después de una validación exitosa, el servidor generará un código aleatorio y temporal para la sesión activa, lo almacenará como credencial de sesión y lo invalidará al cerrar o liberar la sesión.

Las respuestas para meseros y administradores no expondrán códigos de acceso de mesas no relacionadas. Los intentos inválidos se registrarán y tendrán límites por sesión/IP para reducir ataques de adivinación. La validación y apertura se ejecutarán en una transacción con bloqueo de la reserva y de las mesas vinculadas para impedir reutilización concurrente.

### Role and warning delivery

Administradores de restaurante y plataforma podrán ejecutar todas las acciones. El mesero podrá gestionar reservas autorizadas para sus mesas y recibir advertencias; cocina no verá esas acciones. Las advertencias se consultarán por polling mientras el panel esté abierto y quedarán en historial.

## Data and migration

- Añadir columnas/entidades para código exclusivo, estado de llegada/no presentación y eventos de reserva si no existen.
- Añadir ajustes por restaurante para minutos de apertura anticipada y tolerancia posterior.
- Añadir índices por restaurante, estado y horario.
- Mantener compatibilidad con reservas existentes asignando estado confirmado y migrando códigos de forma segura.

## Risks

- Un reset amplio puede ser irreversible; la UI debe mostrar restaurante, alcance y confirmación explícita.
- Dos consultas divergentes pueden volver a duplicar pedidos; la proyección compartida debe ser la única usada por Resumen y Operación.
- El polling no reemplaza una cola durable; las advertencias deben persistir en base de datos para no perderse.
- Una reserva creada mientras una mesa está ocupada requiere advertencia desde la creación y nuevamente al entrar en ventana.
