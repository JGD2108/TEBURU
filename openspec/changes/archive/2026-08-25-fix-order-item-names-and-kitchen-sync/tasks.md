## 1. Datos y migración

- [x] 1.1 Crear la migración para agregar el nombre histórico del plato a `order_items` y poblarlo desde `menu_items` para pedidos existentes.
- [x] 1.2 Actualizar los tipos compartidos y las validaciones para que las nuevas líneas de pedido siempre tengan nombre histórico.
- [x] 1.3 Modificar la creación transaccional de pedidos para capturar nombre, cantidad, precio y notas desde el menú validado del restaurante.

## 2. APIs y lectura de pedidos

- [x] 2.1 Normalizar las respuestas de pedidos de mesa, salón, administrador, historial y KDS para exponer un nombre de plato consistente.
- [x] 2.2 Aplicar fallback temporal al catálogo para datos antiguos y asegurar que ninguna vista autorizada quede con un nombre vacío cuando exista una fuente válida.
- [x] 2.3 Revisar filtros de restaurante, sesión y rol en las consultas modificadas y añadir pruebas de aislamiento entre restaurantes.

## 3. Sincronización de cocina

- [x] 3.1 Confirmar la publicación Realtime de `order_items` y documentar/verificar la suscripción usada por el KDS.
- [x] 3.2 Reducir el polling de respaldo del KDS a 10 segundos o menos, conservar el indicador de conexión y evitar intervalos duplicados al cambiar de estación.
- [x] 3.3 Verificar que las tarjetas de cocina muestren mesa, cliente, cantidad, nombre, notas, prioridad, estación y estado después de una actualización.

## 4. Interfaces y pruebas

- [x] 4.1 Actualizar las vistas de mesa, administrador, mesero e historial para consumir el campo normalizado sin perder precio ni estado.
- [x] 4.2 Añadir pruebas de creación de pedido y lectura histórica después de modificar o desactivar un plato del menú.
- [x] 4.3 Añadir pruebas de KDS para nueva comanda, actualización de estado, fallback por polling y recuperación de Realtime.
- [ ] 4.4 Ejecutar typecheck, lint, pruebas enfocadas, validación de migraciones, validación OpenSpec y revisión de diferencias.
