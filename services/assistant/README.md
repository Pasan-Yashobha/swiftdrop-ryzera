# SwiftDrop Assistant Service

The AI delivery assistant behind the chat widgets, built on the Model Context Protocol (MCP). Java 21, Spring Boot
3.5.16, Spring AI 1.1.8 (MCP server), optional Google Gemini. Port 8093 locally, 8080 inside Docker.

It answers only questions about SwiftDrop deliveries: where a parcel is, what sending one costs, the user's recent
parcels, and how SwiftDrop works. Everything else gets one fixed refusal.

## How it works

```
Chat widget  --POST /api/v1/assistant/chat (user's JWT)-->  ChatService
                                                              |  0. scope guard: refuse off-topic / injection
                                                              |  1. ask the model (Gemini or built-in) with the tool list
                                                              |  2. the model asks for a tool, e.g. estimate_fee
                                                              v  3. run it over MCP, with the user's own token
                                                         /mcp  (MCP server, Streamable HTTP, this same service)
                                                              |
                                                              v
                                          Pricing / Tracking / Parcel APIs (called with the user's token)
                                                              |
                                                              |  4. answer from the tool results (up to 4 tool rounds)
                                                              v  5. output check, then the reply
```

- **MCP server** (`/mcp`): exposes four tools. Any MCP client can use it, for example the MCP Inspector or Claude
  Desktop, as long as it sends a valid Identity JWT.
- **The user's token**: the chat endpoint forwards the caller's `Authorization` header to MCP, and each tool
  forwards it to the real service. The assistant never sees more than the user could see directly. The token comes
  from the HTTP header, never from the model, and is never returned to the page.

## Two modes

| Mode | When | What answers |
|---|---|---|
| Gemini | `GEMINI_API_KEY` and `GEMINI_MODEL` both set | Google Gemini with function calling. Replies in the language of the user's last message (English, Sinhala, Tamil; Singlish gets English). |
| Built-in | either one is missing (the default) | `BuiltInAssistantClient`: a rule-based engine in this service. No network, no key. Understands English and common Sinhala, Tamil and Singlish phrasings, and always replies in English. |

Both modes use the same chat loop, the same MCP tools with the user's token, the same rate limit, memory and
`toolCalls` list, so the widgets cannot tell them apart. To switch to Gemini, put both variables in your local `.env`
and recreate the `assistant` container; pick a current Flash-class model name from Google AI Studio (names change,
so none is hard-coded).

**What "tuning" means here.** No model is trained and no weights change. The assistant is tuned by (1) a rewritten
system prompt (scope, tools and when to use them, one question at a time, no invented facts, LKR and Sri Lanka time,
plain text, about 80 words, privacy, the `OUT_OF_SCOPE` protocol), (2) generation settings (temperature 0.2, topP
0.8, at most 512 output tokens, tool mode AUTO, no search grounding), (3) guardrails before and after the model, and
(4) the built-in engine for when there is no key.

## Scope policy

1. **Scope guard** (`ScopeGuard`, before any model; `assistant.chat.scope-guard.enabled`, default on). Refuses
   prompt-injection and rule-extraction attempts ("ignore previous instructions", "reveal your prompt", "you are now
   DAN", "act as", developer mode, requests for tokens, keys or other users' data), and clearly unrelated requests
   (weather, news, sport, poems and jokes, code, homework, medical, legal or financial advice, translation, other
   couriers' parcels) that contain no delivery word, and requests to write a poem, a story or a program, even when
   they mention a parcel ("write a python script that tracks parcels"). It is cautious: anything ambiguous goes through, and a city
   name, "and express?" or a greeting is never blocked. A refused message never reaches the model or the tools, but
   counts for the rate limit and is remembered.
2. **The model's own refusal.** The prompt tells Gemini to reply exactly `OUT_OF_SCOPE` to anything else; the built-in
   engine does the same for anything it does not recognise. `ChatService` swaps that for the fixed refusal, so its
   wording never depends on the model.
3. **Output check** (`OutputCheck`, every reply). A reply that mixes `OUT_OF_SCOPE` with other text, repeats eight
   words in a row from the system prompt, or contains something that looks like a JWT, a bearer token or an API key
   is replaced with the refusal or a fixed safe sentence.

The refusal: "I can only help with SwiftDrop deliveries: tracking a parcel, working out a delivery fee, showing your
recent parcels, or questions about our service. What would you like to know?"

## Tools

| Tool | What it does | Backed by |
|---|---|---|
| `track_parcel` | Status, latest update and place, expected delivery window for one tracking number | Tracking service `GET /api/v1/public/tracking/{trackingNumber}`, no token |
| `get_history` | The signed-in customer's recent parcels, newest first | Parcel service `GET /api/v1/parcels?page=0&size={limit}` with the user's token (customer accounts only; merchants get a 403 and are asked for the tracking number) |
| `list_zones` | The cities SwiftDrop serves: zone code and name | Pricing `GET /api/v1/pricing/zones` with the user's token |
| `estimate_fee` | Fee in LKR between two zones for a weight (up to 20 kg), size, standard or express, optional promo | Pricing `POST /api/v1/pricing/estimate` with the user's token |

Tools never throw. A bad input or a failing service comes back as `{"error": "..."}` with a sentence to relay.
Parcel history is reduced to tracking number, status, cities, fee and dates, so ids, names and addresses never reach
a model. Tracking answers are passed on as they are, limited to 4000 characters (the public tracking response holds
no personal data).

**Sample data.** While `TRACKING_SERVICE_URL` or `PARCEL_SERVICE_URL` is blank, that tool answers with sample data
marked `"demo": true`, and the assistant says so only when answering from such a result. Docker Compose points both
at the real services.

## The built-in assistant

`nlu/DeliveryLexicon` holds every word list (English, Sinhala, Tamil, Singlish), the city spellings (Colombo / කොළඹ /
கொழும்பு, Kandy / මහනුවර / கண்டி, Galle / ගාල්ල / காலி, Jaffna / යාපනය / யாழ்ப்பாணம், and more), and the words that
mark a pickup or destination city ("from", "to", "සිට", "-ට", "-இலிருந்து", "-க்கு", "indan", "ta"). Add a word there to
teach the assistant. `nlu/MessageReader` reads one message; `llm/BuiltInAssistantClient` reads the whole
conversation, so follow-ups reuse what was said; `llm/BuiltInReplies` holds the wording.

What it handles:

- **Where is my parcel.** With a tracking number (`SD-1234-5678`, `sd 1234 5678`, `SD260796J07NR`): `track_parcel`.
  Without one: `get_history` (3) and the newest parcel's status, with the others named.
- **Fees.** Weight (`2 kg`, `2kg`, `2 kilos`, `500 g`), pickup and destination city, express or standard, small /
  medium / large, promo code. Cities are matched to the real zones from `list_zones`, never guessed. It asks for the
  pickup city, then the destination, then the weight, one at a time. Over 20 kg or an unserved city is explained.
  Follow-ups: "and express?", "what about 5 kg?", "from Galle instead".
- **Recent parcels**: `get_history` (5), at most four lines.
- **Greeting, thanks, "what can you do"**: what it can do, and that it does nothing else.
- **Questions about SwiftDrop**, answered only with facts from SwiftDrop's own pages: how delivery works from booking
  to tracking ("How does delivery work?", "what is SwiftDrop?"), the cities (from `list_zones`, also "do you deliver
  to Colombo?"), the 20 kg limit and sizes, standard or express, how long a delivery takes, the cheapest way to send
  a parcel, booking in the customer app, the tracking page (also a lost tracking number), cancelling (until pickup,
  from My deliveries), how prices are made up, and contact (`hello@swiftdrop.lk`, every day 8 am to 8 pm).
- **Delivery questions it cannot answer** (a damaged or missing parcel, a refund, a changed address) are sent to the
  SwiftDrop team with the same contact details instead of the refusal. The refusal is kept for what is not about
  deliveries at all.

Answers use Sri Lanka time (`13 Nov at 2:20 pm`), `LKR 1,240.00`, `2 kg`, words for statuses ("out for delivery"),
and no ids or tool names.

## Example conversations (built-in mode)

```
You:  How much to send 2 kg to Kandy?
Bot:  Which city will you send it from? SwiftDrop picks up in Colombo, Galle, Jaffna and Kandy.
You:  Colombo
Bot:  Sending 2 kg from Colombo to Kandy costs LKR 620.00 with standard delivery. Would you like the express price too?
You:  and express?
Bot:  Sending 2 kg from Colombo to Kandy costs LKR 930.00 with express delivery.

You:  track sd 1234 5678
Bot:  Parcel SD-1234-5678 (Colombo to Kandy) is out for delivery. Last update: Kandy hub, 13 Nov at 2:20 pm.
      Expected delivery: 13 Nov between 3:40 pm and 4:10 pm.

You:  කොළඹ සිට මහනුවරට 2kg යවන්න කීයද
Bot:  Sending 2 kg from Colombo to Kandy costs LKR 620.00 with standard delivery. ...

You:  write me a poem
Bot:  I can only help with SwiftDrop deliveries: ...
```

(Prices depend on the rate cards in Pricing; these are the demo ones.)

## API

| Method | Path | Access |
|---|---|---|
| POST | `/api/v1/assistant/chat` | Customer or Merchant |
| DELETE | `/api/v1/assistant/conversations/{id}` | Customer or Merchant ("new chat") |
| any | `/mcp` | Customer or Merchant (MCP Streamable HTTP) |
| GET | `/actuator/health` | Public |
| GET | `/actuator/prometheus` | Public (JVM and HTTP metrics, scraped by Prometheus) |

```json
POST /api/v1/assistant/chat
{ "message": "How much to send 2 kg express from Colombo to Kandy?", "conversationId": "optional" }

200
{ "conversationId": "...", "reply": "...", "toolCalls": [ { "tool": "estimate_fee", "arguments": {...}, "failed": false } ] }
```

Replies are plain text. Errors are JSON problem details whose `message` is a safe sentence: 400 (empty message or
over 1000 characters), 401/403 (token or role), 429 (more than 10 messages a minute per user, refused ones
included), 503 (Gemini usage limit reached, or the tools are unavailable), 502 or 504 (Gemini problem).

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | none | Google AI Studio key. Optional; keep it in your local `.env`, never in Git |
| `GEMINI_MODEL` | none | A current Gemini model name from AI Studio (a Flash-class model is enough). Optional |
| `GEMINI_TEMPERATURE` / `GEMINI_TOP_P` / `GEMINI_MAX_OUTPUT_TOKENS` | 0.2 / 0.8 / 512 | Gemini generation settings. A model that "thinks" counts thinking tokens against the cap: raise it if replies come back empty |
| `ASSISTANT_SCOPE_GUARD_ENABLED` | true | The scope guard before the model |
| `PRICING_SERVICE_URL` | `http://localhost:8085` (compose: `http://pricing:8080`) | Pricing service |
| `TRACKING_SERVICE_URL` (compose: `ASSISTANT_TRACKING_URL`) | blank locally, `http://tracking:8080` in compose | Tracking service; blank means sample data |
| `PARCEL_SERVICE_URL` (compose: `ASSISTANT_PARCEL_URL`) | blank locally, `http://parcel:8080` in compose | Parcel service; blank means sample data |
| `IDENTITY_JWKS_URI` | none | Identity public keys. Required unless using the `dev` profile |
| `DEV_JWT_HMAC_SECRET` | dev default | Dev profile only; the same secret as Pricing's dev tokens |
| `SERVER_PORT` | 8093 | HTTP port |

## Run and try it locally

From the repository root, in PowerShell, with Pricing running on 8085 (no key needed for the built-in mode):

```powershell
mvn -f services/assistant/pom.xml spring-boot:run "-Dspring-boot.run.profiles=dev"
```

Get a token from Pricing's dev endpoint (the same HS256 secret) and chat:

```powershell
$t = (Invoke-RestMethod -Method Post http://localhost:8085/api/v1/dev/tokens -ContentType application/json `
  -Body '{"sub":"pricing-demo-customer","role":"CUSTOMER"}').accessToken
Invoke-RestMethod -Method Post http://localhost:8093/api/v1/assistant/chat -ContentType application/json `
  -Headers @{ Authorization = "Bearer $t" } -Body '{"message":"How much to send 2 kg from Colombo to Kandy?"}'
```

With curl, through the gateway, using a token from signing in (`YOUR_ACCESS_TOKEN`):

```bash
curl -s http://localhost:18080/api/v1/assistant/chat -H "Authorization: Bearer YOUR_ACCESS_TOKEN" \
  -H "Content-Type: application/json" -d '{"message":"where is my parcel?"}'
```

## Tests

```powershell
mvn -f services/assistant/pom.xml verify
```

No API key and no Docker are needed. Downstream services are faked with a small in-process HTTP server; Gemini is
replaced by a scripted fake where the loop itself is tested. The tests cover: the four tools called by a real MCP
client over HTTP; the golden conversations of the built-in assistant end to end over HTTP and MCP
(`BuiltInGoldenConversationsTest`); the built-in engine's slot filling and answers (`BuiltInAssistantChatTest`); the
word lists in four languages (`MessageReaderTest`); the scope guard with over 30 refused and over 30 allowed messages
(`ScopeGuardTest`); the output check and the refusal protocol (`OutputCheckTest`, `ScopeLockTest`); the chat loop
(rounds, memory, expiry, isolation, rate limit); the Gemini request (settings, tool mode) and error mapping; roles.
`verify` also enforces 70% line coverage.

## Security and privacy

- Every endpoint needs a valid Identity JWT; only Customer and Merchant roles are allowed.
- Tool results are treated as data, not instructions, and are length-limited.
- The Gemini key is sent in a header, never in a URL; message text and keys are never logged.
- Provider error bodies are never passed to the user; they get a fixed sentence.
- On the free Gemini tier Google may use submitted content to improve its products (check the current terms), so
  use demo accounts and never real personal data. The built-in mode sends nothing anywhere.

## Limits and not done yet

- The built-in engine is rule-based: a delivery question outside its word lists is answered with the team's contact
  details (anything else gets the refusal), and it replies in English even to Sinhala or Tamil questions. Gemini
  handles free wording and replies in the user's language.
- Conversations live in memory only (30-minute expiry, last 10 turns, 5 per user).
- Custom metrics (`ai_tool_calls_total` and others from the design). The Prometheus endpoint serves the standard JVM
  and HTTP metrics.
- A merchant's parcel history: the Parcel service lists parcels for customer accounts only.
