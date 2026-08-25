## 1. Reset y autorización

- [x] 1.1 Auditar el modelo de roles y añadir una autorización explícita para reset de administrador de plataforma sobre restaurante seleccionado.
- [x] 1.2 Implementar reset transaccional de sesiones, pedidos, clientes, cuentas, asignaciones, llamados, notificaciones, reservas e historial operativo.
- [x] 1.3 Ajustar Settings para mostrar el reset solo a plataforma con alcance, confirmación y resultado claros.
- [x] 1.4 Añadir pruebas de aislamiento, permisos, rollback y preservación de menú/estructura.

## 2. Proyección de mesas y pedidos

- [x] 2.1 Crear una proyección compartida de sesiones activas, grupos, mesas y pedidos.
- [x] 2.2 Eliminar pedidos de sesiones cerradas, huérfanas o sin mesa activa de métricas y listados.
- [ ] 2.3 Renderizar una sola tarjeta por mesa o grupo con cliente, platos, cantidad y estados.
- [x] 2.4 Reducir Resumen General a métricas y retirar acciones/listados duplicados.
- [x] 2.5 Añadir pruebas de no duplicación, agrupación y aislamiento por restaurante.

## 3. Configuración y ciclo de reservas

- [x] 3.1 Añadir ajustes generales de minutos de apertura anticipada y tolerancia posterior.
- [x] 3.2 Añadir código exclusivo, llegada, no presentación y eventos de advertencia al modelo de reservas.
- [x] 3.3 Crear/actualizar APIs para crear, editar, confirmar, marcar llegada, cancelar, no presentada, liberar, reprogramar e historial.
- [x] 3.4 Validar QR, código, reserva, mesas y ventana antes de abrir una sesión reservada.
- [x] 3.5 Evaluar reservas vencidas idempotentemente y liberar mesas no presentadas.
- [x] 3.6 Generar advertencias persistentes cuando una reserva habilitada encuentra mesas ocupadas.

## 4. Experiencia de Operación y Reservas

- [x] 4.1 Añadir entrada visible «Nueva reserva» sin depender de selección previa oculta.
- [x] 4.2 Implementar formulario intuitivo con selección de mesas, horario, cliente y personas.
- [x] 4.3 Implementar gestión de reservas existentes y acciones condicionadas por rol.
- [ ] 4.4 Mostrar advertencias de conflicto y reservas no presentadas a administradores y meseros por polling.
- [ ] 4.5 Eliminar duplicación visual y funcional con Resumen General.

## 5. Verificación

- [x] 5.1 Ejecutar typecheck y lint.
- [x] 5.2 Ejecutar pruebas enfocadas de reset, reservas, proyección de pedidos y permisos.
- [x] 5.3 Validar OpenSpec, actualizar Graphify y revisar diferencias.

## 6. Separación segura de credenciales de reserva y sesión

- [x] 6.1 Añadir una credencial temporal de sesión separada del código exclusivo de reserva y migrar sesiones existentes sin romper sesiones activas.
- [x] 6.2 Cambiar la apertura por QR para validar la reserva y después generar el código de sesión dentro de una transacción con bloqueo de reserva y mesas.
- [x] 6.3 Invalidar el código de sesión al cerrar, liberar o cancelar la sesión y evitar que el código de reserva funcione en `/api/table/join`.
- [x] 6.4 Dejar de exponer códigos de acceso de mesas no relacionadas en respuestas de meseros/administradores; mostrar solo la credencial autorizada para el contexto actual.
- [x] 6.5 Registrar y limitar intentos inválidos sin revelar la existencia de reservas, con pruebas de aislamiento entre restaurante, mesa, reserva y sesión.
