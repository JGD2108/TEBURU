## 1. Modelo y autorización

- [x] 1.1 Crear migraciones para reservas, mesas reservadas, auditoría de operaciones y los índices por restaurante, grupo y horario.
- [x] 1.2 Definir tipos y contratos compartidos para mesas, grupos, sesiones, reservas, códigos y eventos de auditoría.
- [x] 1.3 Centralizar la validación de rol, restaurante, grupo, reserva y estado para administrador de restaurante, superadministrador y mesero.

## 2. Operaciones transaccionales de mesas

- [x] 2.1 Crear el servicio transaccional común para asignar, reasignar, desasignar y actualizar conjuntamente `tables`, `sessions` y `session_tables`.
- [x] 2.2 Permitir que administradores operen cualquier mesa autorizada y que meseros se asignen o retiren de mesas propias/sin responsable.
- [x] 2.3 Aplicar las operaciones a grupos completos y rechazar acciones parciales o mezclas de grupos incompatibles.
- [x] 2.4 Migrar las rutas existentes de overview, gestión de mesas, autoasignación y activación al servicio común.

## 3. QR, sesiones y código de acceso

- [x] 3.1 Hacer idempotente la apertura por escaneo QR y la apertura manual, ocupando la mesa y reutilizando la sesión/código activos.
- [x] 3.2 Exponer el código al personal, validar la entrada del cliente y conservar los intentos ilimitados sin mutar la sesión ante códigos incorrectos.
- [x] 3.3 Añadir regeneración administrativa del código, invalidación del anterior y revocación al cerrar la sesión.
- [x] 3.4 Cubrir sesiones compartidas por varios clientes del mismo QR y grupos de mesas con un solo código.

## 4. Reservas

- [x] 4.1 Crear APIs para crear, consultar, modificar, cancelar y listar reservas por horario, cliente, personas y grupo de mesas.
- [x] 4.2 Bloquear apertura y acceso QR durante reservas activas, permitiendo la operación fuera de la ventana reservada.
- [x] 4.3 Añadir vista de reservas con validación de solapamientos, confirmaciones y estados operativos.

## 5. Paneles y acciones masivas

- [x] 5.1 Separar la experiencia en operación en vivo, gestión de mesas y reservas/historial, manteniendo una proyección consistente.
- [x] 5.2 Añadir filtros por estado, mesero, grupo y pedidos pendientes, mostrando código, sesión y responsabilidad actual.
- [x] 5.3 Implementar acciones masivas de asignar, desasignar, abrir, cerrar y reservar con validación previa y commit atómico.
- [x] 5.4 Añadir confirmaciones y mensajes de conflicto sin aplicar cambios parciales.

## 6. Cierres y notificaciones

- [x] 6.1 Mantener el cierre normal bloqueado mientras existan platos no entregados y conservar el flujo de entrega por plato.
- [x] 6.2 Implementar cierre forzado exclusivo de administradores, con aprobación individual, motivo y registro de cada plato pendiente.
- [x] 6.3 Notificar internamente al mesero anterior y al nuevo cuando cambie la responsabilidad, con recuperación por polling y sin notificaciones externas.
- [x] 6.4 Revocar accesos, liberar grupos y cerrar sesiones únicamente después de completar las validaciones de cierre.

## 7. Historial y verificación

- [x] 7.1 Registrar asignaciones, aperturas, códigos, reservas, cierres, cierres forzados y acciones masivas con actor, fecha, alcance, resultado y motivo.
- [x] 7.2 Añadir pruebas de permisos, aislamiento por restaurante, concurrencia, grupos, QR, códigos, reservas, notificaciones y cierres.
- [x] 7.3 Ejecutar typecheck, lint, pruebas enfocadas, validación OpenSpec, actualización de Graphify y revisión de diferencias.
