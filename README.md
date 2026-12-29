🧑‍🧑‍🧒

# ELIAN · Bitácora de cuidados

Aplicación estática con JavaScript, Supabase y Web Push. Para probar la PWA usa HTTPS o localhost. El directorio raíz contiene index.html. No se requiere empaquetador.

## Módulos

- js/app.js coordina la sesión, los formularios y las vistas.
- js/storage.js gestiona Supabase y la sincronización con Realtime.
- js/inventory.js calcula movimientos y devoluciones de inventario.
- js/notifications.js controla los avisos locales por etapa. sw.js recibe Web Push y abre la app para confirmar dosis.
- js/outbox.js conserva en IndexedDB los registros pendientes por cuenta.
- js/dashboard.js presenta el resumen diario y los accesos a las etapas de js/baby3d.js.
- js/schedule.js calcula horarios, js/charts.js dibuja gráficos y js/whitenoise.js controla sonido.

## Sin conexión

Con una sesión abierta se pueden crear registros de sueño, salud, gases y tiempo boca abajo sin adjuntos. Se reintentan al recuperar la conexión, al entrar y al pulsar el botón de pendientes. El resumen muestra los registros recibidos del servidor. Los pendientes permanecen en ese navegador hasta recibir confirmación. Borrar los datos del sitio borra la cola. El inicio de sesión, las ediciones, las dosis, los adjuntos y los movimientos de stock requieren conexión.

## Preparación de Supabase

Validar en un entorno de prueba que care_logs.id admite UUID asignados por el cliente, que el usuario puede consultar sus registros y que elian_settings.supplies es jsonb. Antes de aplicar supabase/migrations/202612290001_elian_doses.sql revisar la siguiente consulta.

    select schedule_id, dose_index, count(*) from public.care_doses
    group by schedule_id, dose_index having count(*) > 1;

Si devuelve filas, revisar los casos con sus cuidadores antes de migrar. El índice único rechazará los duplicados. La función elian_apply_dose opera con permisos del cuidador y guarda el cambio de estado y el movimiento de fórmula en la misma transacción. En registros con movimiento guardado se devuelve a la fórmula original la cantidad realmente descontada. Las dosis antiguas sin movimiento se calculan con la configuración disponible. Si la función no existe se usa la actualización condicional anterior en dos pasos, sin garantía transaccional. Las altas manuales de alimentación y pañales también mantienen el ajuste separado.

## Verificación y publicación

Abrir tests/check.html en Edge o Chrome con un perfil de prueba y comprobar PASS. Las pruebas usan almacenamiento local y un cliente simulado. Probar además en dos sesiones de ensayo que al confirmar simultáneamente una dosis solo cambia una vez el stock, que al revertirla se recupera el saldo y que se reciben los avisos reales en los dispositivos previstos.

Ejecutar tools/version.ps1 en PowerShell antes de publicar, en un entorno que permita scripts. Calcula una huella de los recursos y actualiza index.html, js/app.js y sw.js. Ejecutarlo de nuevo sin cambios debe producir la misma versión. Publicar juntos los recursos web y verificar que el nuevo Service Worker se activa. Una precarga incompleta deja la versión anterior instalada.