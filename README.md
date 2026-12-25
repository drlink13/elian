# Cuidado Bebé — Bitácora y Alertas

Aplicación web con temática azul diseñada para registrar de forma sencilla, rápida y dinámica el cuidado diario de un bebé, con sistema de inicio de sesión, cálculo automático de indicaciones médicas y alertas en tiempo real.

## Funcionalidades

- **Inicio de sesión y cuidadores**: Registro e ingreso con usuario/correo y contraseña (guardado seguro local con hash SHA-256) y soporte para múltiples cuidadores.
- **Alertas al iniciar sesión y eventos próximos**:
  - Al ingresar, muestra un resumen emergente y un panel superior en vivo con eventos vencidos y próximos (ej. *"En 20 minutos debe tomar leche"*, *"En 20 minutos debe tomar fórmula"*, *"Toca pastilla en 15 min"*).
  - Recordatorios configurables de alimentación (leche materna, fórmula, comida) y notificaciones opcionales del navegador.
- **Registro rápido con hora actual o editable**:
  - **Alimentación**: Leche materna, fórmula, leche extraída, comida/papilla o agua, con cantidad opcional y registro integrado (y editable después) de **chanchos (eructos)** y **peos (gases)** después de comer.
  - **Pañal**: Registro dinámico de **pipí**, **caca** o ambos, con detalles opcionales.
  - **Rutina diaria**: Control diario de **baño diario** y **aseo diario** (con sub-tareas opcionales) y registro de hora.
- **Indicaciones médicas y cálculo automático**:
  - Agrega indicaciones como *"Pastilla cada 4 horas empezando a las 03:00"*.
  - Calcula automáticamente todas las tomas programadas y permite marcar cada dosis como **Tomada**, **No tomada** o **Pendiente**, mostrando el progreso en tiempo real.
- **Historial por fecha y respaldo**: Navega por días anteriores, filtra registros y exporta/importa copias de seguridad en formato JSON.

## Uso local o en GitHub Pages

Este proyecto está desarrollado en HTML5, CSS3 y JavaScript moderno (sin dependencias externas de compilación), por lo que puede abrirse directamente en el navegador o publicarse en **GitHub Pages** desde la rama principal.
