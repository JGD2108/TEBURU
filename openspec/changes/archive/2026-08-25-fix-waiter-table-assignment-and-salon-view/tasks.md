## 1. API del salón y autorización

- [x] 1.1 Actualizar `/api/salon` para devolver todas las mesas del restaurante al mesero, incluyendo estado, asignación, grupos y pedidos activos con sus detalles.
- [x] 1.2 Crear la operación de autoasignación de mesa para meseros con bloqueo transaccional, idempotencia y rechazo de mesas pertenecientes a otro mesero.
- [x] 1.3 Mantener sincronizados `tables.assigned_waiter_id` y `sessions.waiter_id` al autoasignar una mesa ocupada o agrupada.
- [x] 1.4 Revisar activación, entrega y checkout para garantizar que el mesero solo pueda mutar mesas propias y que el administrador conserve sus permisos.

## 2. Panel del mesero

- [x] 2.1 Mostrar todas las mesas con etiquetas claras de disponible, ocupada, asignada a este mesero o asignada a otro.
- [x] 2.2 Añadir botón `Asignarme` para mesas sin responsable y actualizar la vista después de una asignación exitosa o conflictiva.
- [x] 2.3 Mostrar pedidos activos al abrir o expandir una mesa, incluyendo cliente, plato, cantidad, notas y estado.
- [x] 2.4 Mostrar activar, confirmar entrega y liberar únicamente para mesas asignadas al mesero actual; dejar las mesas de otros meseros en solo lectura.

## 3. Pruebas y verificación

- [ ] 3.1 Añadir pruebas de API para visibilidad completa, aislamiento por restaurante y detalles de pedidos activos.
- [ ] 3.2 Añadir pruebas de autoasignación: mesa libre, mesa ocupada, idempotencia, concurrencia y rechazo de mesa de otro mesero.
- [ ] 3.3 Añadir pruebas de activación, entrega y checkout con propietario correcto e incorrecto, incluyendo grupos de mesas.
- [ ] 3.4 Añadir pruebas de componente para estados de mesa, botón `Asignarme`, pedidos visibles y acciones restringidas.
- [ ] 3.5 Ejecutar typecheck, lint, pruebas enfocadas, validación OpenSpec, actualización de Graphify y revisión de diferencias.
