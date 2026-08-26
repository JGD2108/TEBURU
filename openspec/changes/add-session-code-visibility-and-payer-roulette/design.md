## Context

El salón ya obtiene datos de mesas y sesiones dentro del restaurante del personal, pero la interfaz limita la presentación del código a mesas propias. Las sesiones creadas desde reservas conservan una credencial de sesión distinta del código de reserva. El cliente ya dispone de cuenta y pago dividido, y contiene una ruleta visual local con participantes ficticios que no persiste ni coordina teléfonos.

## Goals / Non-Goals

**Goals:**

- Entregar al personal autorizado el código de cada sesión activa en su contexto de restaurante, sin relajar el aislamiento entre restaurantes.
- Convertir la ruleta en una decisión única, aleatoria y persistente por sesión, con una selección explícita de participantes identificados.
- Mantener el flujo de pago dividido independiente del resultado de la ruleta.

**Non-Goals:**

- No procesar pagos, cargar tarjetas ni marcar una cuenta como pagada automáticamente.
- No requerir aprobación de los participantes seleccionados ni introducir una función de votación.
- No intentar detectar carritos pendientes en otros teléfonos; el bloqueo de carrito se aplica a quien intenta iniciar el giro.

## Decisions

### Códigos de sesión desde la lectura autorizada del salón

La consulta que alimenta el salón incluirá el código actual de todas las mesas que compartan una sesión activa del restaurante solicitado, sin condicionarlo a que el mesero sea el responsable. La interfaz mostrará ese valor en tarjetas activas tanto de meseros como de administradores. El control de acceso continúa en el servidor: un mesero solo consulta su restaurante, mientras que el administrador de plataforma opera dentro del restaurante que haya seleccionado.

Para reservas, se mostrará el código de la sesión creada al abrirse la reserva; antes de la hora de inicio no existe una sesión activa que revelar. El código de reserva seguirá siendo un dato separado y no se reutilizará como credencial de sesión.

### Identidad de participantes al entrar a la mesa

La entrada pública validará un nombre recortado y no vacío antes de crear o reutilizar el registro de cliente. El servidor será la autoridad final para impedir participantes sin nombre, incluso si un cliente omitiera la validación visual.

### Sorteo persistente y atómico por sesión

Se añadirá una entidad de resultado de ruleta vinculada de forma única a una sesión, más filas de participantes seleccionados. La operación de giro bloqueará la sesión y validará que el iniciador y todos los participantes pertenezcan a la sesión activa y tengan nombre. Generará el índice ganador en el servidor, guardará el total de pedidos enviados en ese momento y responderá el resultado persistido.

Un índice único por `session_id` y una transacción hacen que dos solicitudes simultáneas converjan en un resultado. Si ya existe, la ruta devuelve el resultado guardado en lugar de volver a elegir. Esto es preferible a elegir en el navegador porque cada cliente ve el mismo ganador y no puede manipular la selección aleatoria local.

### API de lectura y escritura separadas para clientes y personal

Los clientes de una sesión activa podrán consultar el resultado y solicitar un giro con su cookie de invitado. El salón y las vistas administrativas recibirán una proyección de solo lectura del resultado, limitada al restaurante autorizado. La respuesta compartida contiene ganador, participantes, total y momento del giro, sin exponer participantes de otra sesión.

### Experiencia móvil de ruleta

La cuenta mostrará el selector “Todos” o participantes individuales, una confirmación que resume quiénes entrarán y una animación solo después de que el servidor acepte el giro. Mientras el resultado no llega se deshabilitan acciones duplicadas. Si el carrito local tiene artículos, el control se bloquea con una explicación para enviar o eliminarlos. Una vez existe el resultado, todos los teléfonos muestran la misma tarjeta de ganador y la ruleta deja de ofrecer otro giro; las alternativas existentes de división permanecen disponibles.

## Risks / Trade-offs

- [Competencia entre dos teléfonos] → Transacción, restricción única y respuesta idempotente del resultado existente.
- [Credencial expuesta a personal fuera de contexto] → Consultas y rutas limitadas por restaurante y rol; el administrador de plataforma necesita un restaurante seleccionado.
- [Resultado de ruleta no coincide con pedidos posteriores] → El resultado conserva el total facturable al momento del giro y se etiqueta como tal; no bloquea el pago dividido si la cuenta cambia.
- [Clientes sin nombre heredados] → Validar en el ingreso y excluir/rechazar registros no identificados al seleccionar participantes.
- [Carritos locales no observables por el servidor] → Bloqueo explícito en la interfaz del iniciador; el total del servidor solo cuenta pedidos ya enviados.

## Migration Plan

1. Crear las tablas e índices de resultado y participantes de ruleta con llaves foráneas a sesión, restaurante y usuarios de sesión.
2. Desplegar las rutas y consultas protegidas antes de activar la interfaz de giro.
3. Habilitar las tarjetas de código y la ruleta móvil, verificando mesas normales, reservas activas, cuentas con varios clientes y accesos de plataforma seleccionados.
4. Si se requiere reversión, ocultar las nuevas acciones y rutas de interfaz; conservar los resultados históricos de ruleta sin afectar sesiones ni pagos existentes.
