# Accounting dashboard

Password-protected static snapshot. Any of the issued passwords unlocks the same data.

Open the GitHub Pages URL, enter a password, then browse the queues.

Rebuild from the private vault:

```sh
# .publish-passwords — 4 lines, one password each
node projects/accounting-dashboard/dashboard/publish-public.mjs --repo-dir ../accounting-dashboard --push
```
