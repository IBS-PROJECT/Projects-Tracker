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

## Project stages
Every project has 5 stages: Planning, Developing, Automation, Testing, Deployment.
Each stage is Not started, In progress or Done. Set them in the project form, or use
"Move to next stage" on a dashboard card. The app records who changed each stage and when,
and the Activity log lists every stage change.

## Team access codes
The admin can see, copy, edit and reset each team member's access code, and rename people
(renaming also updates their name on project teams). Changing a name or code logs that person out.

Codes are stored so that the admin can read them. Anyone with access to the Netlify site's
Blobs storage can read them too, so use codes only for this app and not passwords used elsewhere.

Users added before this update have only a scrambled copy of their code, so their code can't be shown.
Their old code still works. To make it visible, use Edit to set a new code and share it with them.
