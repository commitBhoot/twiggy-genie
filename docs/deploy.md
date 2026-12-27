# Put Twiggy online

Checked against the code and the Vercel and Neon docs on 27 December 2026. The live site was set up that day in a shorter way: import the repo in Vercel first, then **Storage**, **Create Database**, **Neon** creates the database there and sets `DATABASE_URL`. Choose **Redeploy** afterwards.

Never paste a key or the database address into a chat, an issue or this repo.

## 1. Database (Neon)

1. Sign up at neon.com on the Free plan and create a project called `twiggy`.
2. Region: **AWS Asia Pacific (Singapore)**. It cannot be changed later.
3. Click **Connect**, keep **Connection pooling** on, and copy the address. It must contain `-pooler`.

## 2. Spending limit

Set a monthly limit at your AI provider. `/api/eval/token` is open to everyone, as the contest asks, and its tokens can use the chat.

## 3. Site (Vercel)

1. Sign up at vercel.com **with GitHub**, on the Hobby plan.
2. Open vercel.com/new and import `twiggy-genie`. Set **Application Preset** to **Next.js** if it says Services. Leave the build settings alone.
3. Under **Environment Variables** add these. All but the first and last are in your `.env.local`.

| Name | What it does |
|---|---|
| `DATABASE_URL` | The Neon address. Required |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_REASONING_EFFORT` | Genie's chat |
| `STT_API_KEY`, `STT_MODEL` | Voice |
| `YOUTUBE_API_KEY` | Trending reels |
| `CATALOGUE_SECONDS` | Set it to `300`: far less data to load from the free database |

4. Mark `DATABASE_URL` and every name ending in `_KEY` as secret. Do not add `ADMIN_EMAILS` yet.
5. Click **Deploy**. Then use the address shown under **Domains**: Vercel adds a word when the plain name belongs to somebody else.

## 4. Check

1. In a private window, sign up. The first visit takes some seconds, because the tables are filled then.
2. Send Genie a message, order a dish, approve it, and watch its status change. Try the microphone.
3. Test the contest's token and the MCP server:

```powershell
$app = "https://YOUR-APP.vercel.app"
$token = (Invoke-RestMethod -Method Post -Uri "$app/api/eval/token" -ContentType "application/json" -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}').token
$headers = @{ Authorization = "Bearer $token"; Accept = "application/json, text/event-stream" }
(Invoke-RestMethod -Method Post -Uri "$app/mcp" -Headers $headers -ContentType "application/json" -Body '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}').result.tools.name
```

It should list 16 tools, the contest's eight among them.

4. To approve creator posts: sign up on the live site with your admin email **first**, because emails are not verified. Then add `ADMIN_EMAILS` and choose **Redeploy**. Any change to a variable needs a redeploy.

If something fails, open **Logs** in Vercel. The free plan keeps one hour.
