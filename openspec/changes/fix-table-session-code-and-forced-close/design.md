## Context

La apertura por QR ya crea y persiste un código de sesión, pero la respuesta pública no debe exponerlo y la proyección administrativa actual no lo incluye. El componente de salón se reutiliza para administradores y meseros aunque consulta una ruta de notificaciones exclusiva de meseros. El cierre forzado combina varias actualizaciones dentro de una transacción, pero los errores inesperados se reducen a una respuesta 500 genérica.

## Goals / Non-Goals

**Goals:**

- Proyectar el código vigente únicamente a miembros del personal autorizados y mostrarlo junto a cada mesa ocupada.
- Mantener el escaneo QR público sin revelar secretos de sesión.
- Evitar llamadas de notificaciones incompatibles con el rol activo.
- Hacer verificable y atómico el flujo de cierre forzado, con errores seguros y accionables.

**Non-Goals:**

- Cambiar el formato del QR o el mecanismo de autenticación del cliente.
- Exponer códigos de sesión a usuarios no autenticados.
- Cambiar las reglas comerciales de reservas, entrega normal o asignación de mesas.

## Decisions

### Proyección de código separada del endpoint público

La ruta pública de QR solo devolverá información mínima para continuar el flujo del invitado. La proyección autenticada de Operación y Reservas incluirá el código vigente de cada mesa ocupada y las acciones de abrir/regenerar devolverán una forma de respuesta coherente con ese mismo campo.

Esto evita depender de un valor temporal mostrado en el navegador del cliente y mantiene el secreto dentro de rutas de personal. La alternativa de devolver el código en el QR se descarta porque permitiría a cualquier escaneador unirse a la sesión sin validación adicional.

### Consultas condicionadas por rol

El panel compartido de salón recibirá el rol autenticado o una capacidad equivalente para solicitar notificaciones solo cuando el usuario sea mesero. El endpoint mantiene su autorización actual como límite de servidor.

Permitir el endpoint a administradores se descarta: ampliaría innecesariamente el alcance de notificaciones privadas de meseros y ocultaría el fallo de integración.

### Cierre forzado como una única unidad transaccional observable

La operación conservará una única transacción para bloquear platos pendientes, validar la aprobación, actualizar platos y pedidos, cerrar la sesión, liberar el grupo y registrar la auditoría. Se añadirá registro interno suficiente para identificar la sentencia o restricción fallida, mientras la respuesta al administrador usa mensajes de dominio y no detalles de base de datos.

La alternativa de reintentar cada actualización de forma independiente se descarta porque puede liberar una mesa con pedidos o auditoría incompletos.

### Cobertura de regresión basada en contratos

Las pruebas cubrirán la respuesta pública del QR, la proyección autorizada de código, la ausencia de llamadas de notificaciones desde administración, y éxito/fallo transaccional del cierre forzado. Las pruebas de ruta validarán que los errores conocidos no se conviertan en 500.

## Risks / Trade-offs

- [Una base de datos de producción puede carecer de una migración previa] → Verificar el historial de migraciones y agregar una migración compatible solo si la reproducción identifica una dependencia de esquema.
- [Mostrar un código obsoleto tras regeneración] → La proyección y la respuesta de regeneración usan la misma fuente persistida y el panel se refresca tras la operación.
- [La causa del 500 puede ser una restricción de datos existente] → Registrar el error estructurado en servidor y añadir una prueba de reproducción antes de publicar el arreglo.

## Migration Plan

1. Añadir pruebas de reproducción y aplicar los cambios de rutas y paneles.
2. Ejecutar validaciones de tipos, lint y pruebas de operaciones de mesa.
3. Desplegar primero a un entorno de verificación y probar QR, visualización del código, notificaciones con roles admin/mesero y cierre forzado.
4. Si se detecta una incompatibilidad de esquema, revertir la aplicación y aplicar una migración correctiva separada antes de reintentar.
