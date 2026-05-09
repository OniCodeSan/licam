# Plain HTML starter

For static sites or pages where you've already minted an embed token elsewhere (e.g. CMS plugin, signed URL, build-time mint).

There's only one file: [`index.html`](index.html). Open it directly with the right URL params, or wire it into your CMS template.

```html
<iframe
  src="https://embed.your-aurora.io/?apiBase=…&roomId=…&embedToken=…&expiresAtMs=…"
  allow="autoplay; clipboard-read"
  style="width:100%;aspect-ratio:16/9;border:0"
></iframe>
```

That's the whole integration. Pair with one of the backend kits to mint the token automatically.
