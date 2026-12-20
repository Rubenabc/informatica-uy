# Servidor del truco online

Esta carpeta no se publica en la web (empieza con guion bajo). Tiene el servidor del truco online
(Cloud Functions de Firebase) y las reglas de seguridad de Firestore del proyecto `informatica-uy-juegos`.

## Publicar o actualizar el servidor

1. Entrá a https://console.cloud.google.com con la cuenta del proyecto, elegí el proyecto
   **informatica-uy-juegos** y tocá el ícono de terminal (**Activar Cloud Shell**), arriba a la derecha.
2. Pegá estos comandos, de a uno:

```
rm -rf informatica-uy && git clone --depth 1 https://github.com/Rubenabc/informatica-uy.git
cd informatica-uy/_servidor-truco && npm --prefix functions install
npx -y firebase-tools@latest deploy --only functions,firestore:rules --project informatica-uy-juegos
```

Si pide iniciar sesión: `npx -y firebase-tools@latest login --no-localhost` y después el último comando de nuevo.
Si pregunta cuántos días guardar las imágenes de los contenedores, respondé `1`.

## Qué hay

- `functions/motor.js`: reglas del truco e IA (el mismo motor del juego contra la IA).
- `functions/index.js`: la función `truco` (crear mesas, sentarse, jugar, IA, turnos vencidos).
- `firestore.rules`: reglas de los campeonatos (sin cambios, salvo que los anónimos no crean jugadores)
  y las del truco: cada jugador solo puede leer sus propias cartas.

## Tienda (Mercado Pago)

- La clave de Mercado Pago (Access Token) se guarda como secreto del servidor, nunca en la web ni en GitHub:
  `npx -y firebase-tools@latest functions:secrets:set MP_TOKEN --project informatica-uy-juegos`
  y después se vuelve a publicar con el comando de deploy de arriba.
- Aviso automático de pagos (webhook): en Mercado Pago Developers → la aplicación → Configuración de webhooks,
  URL `https://southamerica-east1-informatica-uy-juegos.cloudfunctions.net/mpAviso`, eventos «Order (Mercado Pago)» y «Planes y suscripciones».
- El Socio es una suscripción con débito automático (`truco_suscripciones`); se cancela desde la tienda o desde Mercado Pago.
- Las compras quedan en la colección `truco_compras` (registro de ventas) y lo que tiene cada jugador en `truco_jugadores`.
