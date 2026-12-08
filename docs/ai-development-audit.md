# Transición de desarrollo asistido por IA

La revisión parte de `481e392c8af4744a542793e3c50368b29163d106` y de las eliminaciones ya presentes en el árbol de trabajo. La auditoría anterior no apareció en los archivos, el historial de Git ni las sesiones locales de Codex para este repositorio. El material histórico se leyó directamente con `git show`.

## Skills y automatización

| Origen | Inventario y decisión |
| --- | --- |
| Plugin oficial `mattpocock-skills` 1.3.2 | 40 archivos `SKILL.md` instalados. El servidor local de Codex enumeró 27 skills habilitadas con el prefijo `mattpocock-skills:`. Incluye las de configuración, dominio, planificación, implementación, triage y revisión necesarias para Teburu. |
| Skills manuales de usuario | 15 en `.agents/skills` del usuario. `code-review`, `implement`, `tdd` y `to-spec` coinciden con el archivo oficial. Las variantes de `grill-me` y `setup-matt-pocock-skills` tienen un ajuste de redacción cada una. Se conservan y Teburu selecciona los nombres con el prefijo del plugin. |
| Skills globales de Codex | Seis del sistema en `.codex/skills` del usuario. `skill-creator` también existe como variante manual. |
| Skill de repositorio | Graphify permanece disponible para consultas puntuales. El índice llevaba 367 archivos versionados, se generó desde `9301d214` y conserva 1.117 de 2.583 nodos de la especificación retirada. La lectura directa del índice permitió localizar símbolos, pero el ejecutable devolvió «Acceso denegado». Se retiró `.codex/hooks.json`, que apuntaba a ese ejecutable con una ruta personal. Git carecía de un hook activo equivalente. |

<details>
<summary>Inventario de skills</summary>

- Plugin oficial disponible en Codex — `ask-matt`, `code-review`, `codebase-design`, `diagnosing-bugs`, `domain-modeling`, `grill-me`, `grill-with-docs`, `grilling`, `handoff`, `implement`, `implement-spec`, `improve-codebase-architecture`, `pr`, `prototype`, `research`, `retro`, `setup-matt-pocock-skills`, `tdd`, `teach`, `to-questionnaire`, `to-spec`, `to-tickets`, `triage`, `wait-what`, `wayfinder`, `wizard`, `writing-for-agents`.
- Archivos adicionales del paquete — `chief-of-staff`, `claude-handoff`, `git-guardrails-claude-code`, `loop-me`, `migrate-to-shoehorn`, `perfect-docs`, `scaffold-exercises`, `setup-pre-commit`, `setup-ts-deep-modules`, `software-factory`, `writing-beats`, `writing-fragments`, `writing-shape`. El servidor local no los enumeró como skills oficiales habilitadas.
- Manuales de usuario — `chained-pr`, `code-review`, `cognitive-doc-design`, `find-skills`, `go-testing`, `grill-me`, `implement`, `judgment-day`, `setup-matt-pocock-skills`, `skill-creator`, `skill-improver`, `skill-registry`, `tdd`, `to-spec`, `work-unit-commits`.
- Sistema — `create-statusline`, `imagegen`, `openai-docs`, `review-agent`, `skill-creator`, `skill-installer`.
- Repositorio — `graphify`.

</details>

## Observaciones para la entrevista de dominio

Estas observaciones sirven para contrastar las respuestas en `grill-with-docs`. Los términos acordados están en el [glosario](../GLOSSARY.md).

| Área | Comportamiento observado | Acuerdo o pregunta de dominio |
| --- | --- | --- |
| Restaurantes y administración | El personal tiene un rol asociado a un restaurante. La administración de plataforma puede elegir un restaurante activo. [Autorización](../src/lib/auth.ts) | Cada local constituye un restaurante y define su límite de administración y datos. |
| Menús y catálogo | El catálogo público y la gestión del menú tienen rutas separadas. Los pedidos conservan un nombre de plato y su precio unitario. [Catálogo](../src/app/api/public/catalog/route.ts), [creación de pedidos](../src/app/api/order/create/route.ts) | ¿Qué término canónico identifica un artículo del catálogo que puede permanecer en pedidos anteriores? |
| Mesas, QR y sesiones | El QR lleva a una mesa física. Varias mesas pueden compartir una sesión activa. El acceso a una sesión y la apertura desde una reserva tienen credenciales distintas. [Gestión de mesas](../src/components/admin/TablesManagerPanel.tsx), [operaciones](../src/lib/table-operations.ts) | El grupo existe durante el servicio. Desde la apertura de una sesión por reserva, pueden compartir el PIN el mesero asignado, el administrador del restaurante y el administrador de plataforma cuando opera ese restaurante. Este criterio confirmado debe contrastarse con las proyecciones actuales. |
| Comensales | Un comensal tiene nombre y un acceso individual revocable dentro de la sesión. Los pedidos y la división de cuenta referencian esa identidad. [Ingreso](../src/app/api/table/join/route.ts), [acceso de comensal](../src/lib/guest-session.ts) | Se confirmó que para identificarse debe indicar nombre y un dato de contacto obligatorio. Queda por elegir el dato y acordar validación, roles con acceso y retención. |
| Pedidos | Un pedido agrupa líneas con cantidad, precio, notas y estado por línea. La entrega actual se confirma por pedido. [Creación](../src/app/api/order/create/route.ts), [entrega](../src/app/api/orders/deliver/route.ts) | El restaurante decide si sirve juntos los platos o cuando estén listos. Teburu debe permitir registrar ambas modalidades. Queda por definir cómo se elige la modalidad y cómo se registra la entrega parcial de una línea con varias unidades. |
| Cocina y estaciones | El KDS muestra recibido, en preparación y listo. Se trabaja con líneas y estaciones. [KDS](../src/components/admin/KitchenPanel.tsx), [estaciones](../src/app/api/kitchen/stations/route.ts) | La estación organiza el trabajo. Dos estaciones pueden compartir espacio físico y mantener colas distintas. |
| Meseros | El salón muestra mesas y la asignación condiciona las acciones. Las alertas de platos listos llegan al panel del mesero. [Salón](../src/app/api/salon/route.ts), [panel](../src/components/admin/WaiterPanel.tsx) | ¿La responsabilidad se asigna por la visita completa o puede cambiar durante el servicio? |
| Reservaciones | Una reserva contiene horario, comensales previstos, mesas y estados de llegada, cancelación y ausencia. La evaluación del ciclo considera tolerancias y mesas ocupadas. [Tipos](../src/lib/table-operations-types.ts), [ciclo](../src/lib/table-operations.ts) | ¿Qué sucede con una reserva cuando la mesa sigue ocupada tras la hora programada? |
| División de cuentas | La solicitud puede repartir por consumo, en partes iguales o con montos personalizados. La ruleta persiste una selección de pagador por separado. [División](../src/app/api/table/bill-splits/route.ts), [ruleta](../src/app/api/table/payer-roulette/route.ts) | Se confirmó que completar la solicitud de división, acreditar cada pago y cerrar la sesión son hechos independientes. |
| Pagos y conciliación | Checkout cierra la sesión. El historial calcula importes a partir de los pedidos. El alcance revisado no mostró un registro independiente de cobros o de conciliación. [Cierre](../src/app/api/table/checkout/route.ts), [historial](../src/app/api/history/route.ts) | Cierre, pago y conciliación son conceptos distintos. Queda por determinar qué evidencia debe acompañar un cobro. |
| Importación por IA | El análisis produce borradores con evidencia y validación. El servidor realiza aprobación y publicación mediante operaciones separadas. [Análisis](./menu-import-analysis.md), [pruebas del contrato](../src/app/api/admin/menu-import/routes.test.ts) | Se confirmó la distinción entre borrador y menú publicado, y entre aprobación y publicación. |

## Pendientes históricos por contrastar

Las casillas históricas son indicios para investigar. La existencia de código o pruebas parciales tampoco acredita que todo el flujo cumpla los criterios históricos.

| Origen histórico | Evidencia actual y seguimiento |
| --- | --- |
| [Visibilidad del código y ruleta](https://github.com/JGD2108/TEBURU/tree/481e392c8af4744a542793e3c50368b29163d106/openspec/changes/add-session-code-visibility-and-payer-roulette) | El flujo persiste la ruleta y las pruebas cubren selección vacía y acceso de comensal. Quedan por contrastar selección parcial, concurrencia, carrito sin enviar, visibilidad autorizada del PIN en reservas y el flujo móvil completo. La apertura de reserva genera un PIN de sesión separado. Las proyecciones de personal revisadas no devuelven ese PIN tras esa apertura. |
| [KDS y alertas al mesero](https://github.com/JGD2108/TEBURU/tree/481e392c8af4744a542793e3c50368b29163d106/openspec/changes/add-kitchen-status-board-and-waiter-ready-alerts) y sincronización de platos | Ya existen las tres columnas del KDS, las alertas por línea y pruebas de rutas/panel. La entrega usa un `order_id`. Validar qué pasa al salir solo uno de dos platos de un pedido y comprobar estado, Realtime y alertas en un recorrido local. |
| [Reset, reservas y consistencia](https://github.com/JGD2108/TEBURU/tree/481e392c8af4744a542793e3c50368b29163d106/openspec/changes/fix-reset-reservations-and-order-consistency) y [cierre forzado](https://github.com/JGD2108/TEBURU/tree/481e392c8af4744a542793e3c50368b29163d106/openspec/changes/fix-table-session-code-and-forced-close) | Resumen General ya muestra métricas y Operación y Reservas tiene polling. Las pruebas cubren algunas operaciones de grupo y rollback. Verificar la tarjeta única por grupo, avisos por conflicto y ausencia en ambos roles, y el recorrido QR → código del personal → cierre forzado de grupo. |
| Salón y experiencia móvil archivados | El código incluye asignación, restricciones de acciones y llamado al mesero. Contrastar pruebas de autoasignación concurrente y aislamiento, acciones sobre grupos y el recorrido móvil de carrito, pedido, cuenta, llamado y acuse por rol. [Archivos históricos](https://github.com/JGD2108/TEBURU/tree/481e392c8af4744a542793e3c50368b29163d106/openspec/changes/archive) |
| Evaluaciones V3/V4/V5 e importación archivadas | Ya hay pruebas deterministas de análisis, permisos, aprobación y publicación. Siguen por acreditar las muestras y páginas de regresión, la comparativa con proveedor real y cuota explícita, y evidencia de observabilidad y rollback del flujo V5. La [guía de rollout](./menu-import-v5-rollout.md) describe V5 como opt-in. Cualquier promoción queda pendiente de decisión y evidencia. |

Los pasos históricos dedicados a validar la herramienta retirada o reconstruir automáticamente el índice eran tareas de infraestructura. Los criterios de comportamiento y sus pruebas siguen siendo la evidencia pertinente para evaluar el producto.

## Validación del entorno

- Git conservó las 103 eliminaciones previas de OpenSpec y las tres eliminaciones previas de `test-results/`. El nuevo `AGENTS.md` sustituye en el árbol de trabajo el archivo que ya se había retirado. `git diff --check` pasó. La revisión del diff verificó que producto, migraciones, dependencias y scripts conservan su contenido.
- El servidor de Codex enumeró las skills oficiales requeridas, cero skills de OpenSpec y ningún hook de Graphify. Una invocación explícita desde `codex exec` leyó `mattpocock-skills:domain-modeling`. Los cinco agentes respondieron desde sus perfiles reales. `security_reviewer` ejecutó con `gpt-6.2-sol` y con la sesión padre en modo de solo lectura, sin apps. El modelo anterior (`gpt-5.4`) fue rechazado por la cuenta durante la comprobación.
- `gh` 2.106.1 quedó disponible en el PATH del usuario y autenticado mediante el almacén de credenciales del sistema. `gh repo view`, `gh issue list` y `gh label list` confirmaron acceso al repositorio, cero issues y las cinco etiquetas aprobadas. Se crearon cuatro etiquetas y se conservó `wontfix`.
- La selección local de Vitest cubrió QR, ruleta, mesas, reservas, checkout, cocina, meseros, división e importación. Pasaron 79 de 81 pruebas en 12 archivos. Los dos casos de [`checkout/route.test.ts`](../src/app/api/table/checkout/route.test.ts) usan un identificador de mesa que la ruta rechaza como UUID inválido y reciben `400`. La ruta, la prueba y la función de validación coinciden con `HEAD`.
