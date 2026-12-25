# Elian — Bitácora Compartida de Cuidado

Aplicación web mobile-first con temática azul sincronizada en tiempo real con **Supabase** para el cuidado diario compartido de **Elian**.

## Características

- **Sincronización compartida en tiempo real (Supabase + Postgres + Realtime)**: Todos los cuidadores desde distintos celulares ven y registran sobre la misma bitácora de Elian al instante.
- **Acceso cerrado gestionado por el administrador**: Sin registro público. Autenticación mediante usuario corto y contraseña respaldada por Supabase Auth y Row Level Security (RLS). Solo el administrador puede crear, desactivar, eliminar usuarios o cambiar contraseñas desde la pestaña **Gestión**.
- **Diseño móvil limpio y profesional**: Sin emojis ni iconos decorativos, navegación inferior fija, modales tipo hoja inferior y modo noche azul marino.
- **Alertas al iniciar sesión y en vivo**: Notifica eventos atrasados y próximos (ej. *"En 20 minutos debe tomar fórmula"*, *"En 20 minutos debe tomar leche"*, *"Toca pastilla"*).
- **Registro rápido con hora actual o editable**: Alimentación (con chanchos y peos editables en un toque), pañales (pipí/caca), baño diario, aseo diario e indicaciones médicas calculadas automáticamente.
