# Accounting dashboard

Password-protected static snapshot.

Open the GitHub Pages URL, enter the shared password, then browse the queues.

Rebuild from the private vault:

```sh
export DASHBOARD_PUBLISH_PASSWORD='…'
node projects/accounting-dashboard/dashboard/publish-public.mjs --repo-dir ../accounting-dashboard --push
```
