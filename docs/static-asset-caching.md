# Static asset caching

The production build already content-hashes its JS/CSS (`dist/assets/...-<hash>.js`),
so those files can be cached forever. The `public/` files (the cn reference
images and their 640 card previews) keep stable names.

Current header, served by `vite preview` (and the dev server):
`Cache-Control: no-cache` with an `ETag` for both hashed assets and AVIF images.
That means a conditional request per file: no duplicate download, but one
round-trip each.

Recommendation for whichever server hosts `voo.run/editor`:

- `dist/assets/*`: `Cache-Control: public, max-age=31536000, immutable`
- `community/brand-references/*.avif`: `public, max-age=604800` (a week) or
  hash the filenames and make them immutable too.

The repository does not contain the server configuration (`scripts/deploy-editor.sh`
sets no cache headers), so this is a deployment-side change and is documented
rather than applied.
