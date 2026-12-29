# Vigilante de pisos

Lee las alertas por email de Idealista, Fotocasa, Habitaclia y pisos.com, extrae los pisos,
los puntúa según `config/criterios.json`, guarda el historial de precios y publica una web con todo.

**Gratis por defecto**: los pisos se leen con reglas fijas (`src/rules/extract.ts`). Si algún día
añades el secreto `ANTHROPIC_API_KEY`, pasa a usar Claude, que entiende cualquier formato y escribe
pros/contras más finos.

```
Portales ──email──> Gmail dedicado ──IMAP──> GitHub Actions (3 veces al día)
                                               │  Claude: extrae + puntúa
                                               │  fusiona, detecta bajadas y duplicados
                                               ├─> data/listings.json (commit)
                                               └─> GitHub Pages (la web)
```

## Probar en local

```bash
npm install
npm run demo      # pisos inventados -> http://localhost:4321
npm test
```

Con un correo real guardado (en Gmail: ⋮ > Descargar mensaje):

```bash
cp .env.example .env   # rellena ANTHROPIC_API_KEY
npm run ingest:file -- correos/alerta.eml
npm run site
```

## Puesta en marcha

1. **Gmail dedicado**: activa la verificación en dos pasos y crea una *contraseña de aplicación*.
2. **Alertas**: en cada portal crea búsquedas guardadas con aviso por email a esa cuenta.
   En Idealista, marca como favoritos los pisos que te interesen para recibir sus bajadas.
3. **GitHub**: sube este repo y en *Settings*:
   - *Secrets and variables > Actions > Secrets*: `GMAIL_USER`, `GMAIL_APP_PASSWORD`.
   - (Opcional, de pago) `ANTHROPIC_API_KEY` para usar Claude, y la variable `CLAUDE_MODEL=claude-haiku-5-5` para que cueste céntimos.
   - *Pages > Source*: **GitHub Actions**.
4. *Actions > Vigilante > Run workflow* para la primera pasada (lee los últimos 14 días).

## Ajustar criterios

Edita `config/criterios.json` (zonas y sus alias, m², habitaciones, piscina, presupuesto y notas para la IA).
Los criterios se vuelven a aplicar a cada piso la próxima vez que llega un correo suyo.

## Limitaciones

- Solo ve lo que el portal pone en el correo: si la alerta no dice si hay piscina, sale como "Piscina ?".
- Los duplicados entre portales se detectan por zona + habitaciones + m² (±2) + precio (±3 %).
- Si el repo es público, la web también lo es (lleva `noindex`, pero cualquiera con el enlace la ve).
