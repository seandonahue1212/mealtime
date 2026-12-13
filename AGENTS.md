# Mealtime

Develop and test locally with `npm start` and `npm test`. Keep changes local by default. Do not use Netlify Agent Runners or automatic AI fixes. Only create a preview if the user requests one.

Publish to production only when the user explicitly requests a production release for the current batch. A previous release request does not authorize another deploy. Review, test and commit the intended changes together, then run `npm run deploy:product -- --confirm-production` once and verify the live revision at /health. The script publishes Git HEAD. Never bypass the release guard or publish automatically after edits, tests or commits.
