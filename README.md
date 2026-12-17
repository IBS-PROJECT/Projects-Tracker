# Launchpad – Project Tracker

Files: index.html (app), netlify/functions/api.mjs (backend), netlify.toml, package.json.

## Deploy
1. Push this folder to a GitHub repo (keep the folder structure as is).
2. Netlify > Add new site > Import from Git > pick the repo. No build command needed.
3. Site settings > Environment variables, add:
   - ADMIN_NAME = your admin login name
   - ADMIN_CODE = your admin access code
4. Trigger a deploy. Data is stored in Netlify Blobs, so it is shared by everyone and survives redeploys.

If you skip step 3, the fallback login is Admin / admin123. Change it before sharing the link.
