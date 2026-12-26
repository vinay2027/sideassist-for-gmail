# Specification

## 1. Parts

| Part | Made with | Job |
| --- | --- | --- |
| Gmail panel | Apps Script, V8 | Screens, Gmail, Calendar, Tasks, hourly check |
| Front door | n8n workflow | The only public address. Checks and routes each request |
| Find client and access | n8n workflow | Finds the HubSpot company and checks access |
| Get skill | n8n workflow | Loads the writing skill |
| RAG search | n8n workflow | Finds passages in the knowledge base |
| RAG add knowledge | n8n workflow, run by hand | Splits, embeds and saves a document |
| Prepare reply | n8n workflow | Writes the reply with the skill and the passages |
| Client summary | n8n workflow | Sums up emails and HubSpot notes |
| Company search | n8n workflow | Searches HubSpot, then calls Web company check |
| Web company check | n8n workflow | Finds a company's website and HR system |
| AI helper | n8n workflow | Meeting times, follow-ups, reading replies, daily summary, notes |
| Database | Supabase | People, skills, knowledge with embeddings, run log |

## 2. The request

The panel sends one `POST` with JSON to the Front door.

```json
{
  "id_token": "signed by Google",
  "action": "prepare_reply",
  "client_email": "sam@client.example",
  "client_first_name": "Sam",
  "subject": "File formats",
  "email_text": "Which file formats do you accept?",
  "note": "Offer a call"
}
```

| Action | Extra fields | Reads HubSpot |
| --- | --- | --- |
| `ping` | None | No |
| `prepare_reply` | `client_email`, `client_first_name`, `subject`, `email_text`, `note` | Yes |
| `client_summary` | `client_email`, `emails` (up to 8: `date`, `from_client`, `subject`, `preview`) | Yes |
| `company_search` | `query` | Yes |
| `read_times` | `email_text`, `data`: `tz`, `email_date`, `proposed` | No |
| `followup_prepare` | `email_text`, `data`: `tz`, `count`, `purpose`, `goal`, `note`, `last_meeting` | No |
| `reply_read` | `email_text`, `data`: `tz`, `goal` | No |
| `daily_summary` | `data`: `tz`, `today`, `threads` (up to 15: `i`, `from`, `subject`, `preview`) | No |
| `notes_actions` | `data`: `tz`, `today`, `notes` | No |

Limits: `email_text` 6,000 characters, `note` 1,000, `subject` 300, `query` 120, and `data` under 20,000. A longer text is cut. `data` that is too large is dropped.

## 3. The answer

Always HTTP 200 with the same fields. Fields that are not used are empty.

```json
{
  "status": "ready",
  "message": "Draft ready. Please read it before sending.",
  "client_name": "", "subject": "", "body": "", "title": "",
  "sections": [{ "title": "", "lines": [""] }],
  "sources": [""], "warnings": [""], "data": {}
}
```

| Status | Meaning |
| --- | --- |
| `ready` | The result is there |
| `ok` | Connected |
| `coming_soon` | Not open for this team, or an unknown action |
| `no_access` | The sign-in or person was refused |
| `not_found` | No client or company was found |
| `no_company_access` | The person may not see this client |
| `needs_person` | Information is missing, or the draft held something like a password |
| `error` | Something failed, or the skill was not found |

What `data` holds:

| Action | `data` |
| --- | --- |
| `read_times` | `title`, `agenda`, `times` (`start`, `minutes`, `tz_known`), `confirmed`, `clear` |
| `followup_prepare` | `purpose`, `goal`, `emails`, `warnings` |
| `reply_read` | `outcome` (`done`, `passed_on`, `refused`, `out_of_office`, `other`), `summary`, `return_date` |
| `daily_summary` | `items` (`i`, `task`, `urgent`, `needs_reply`) |
| `notes_actions` | `actions` (`what`, `who`, `due`, `type`) |

## 4. Who gets in

The Front door refuses a request unless all of these are true:

1. Google confirms the token and the email address.
2. The domain is in `company_domains`.
3. The token has not expired.
4. The client ID is in `google_client_ids`.
5. The person is active in `assistant_users`.
6. The person's team may use the action.

For `prepare_reply` and `client_summary`, the client is found by the HubSpot contact first, then by web domain. Free mail domains such as gmail.com are never matched by domain. The person needs one of these:

- access `all`
- to be the HubSpot company owner, matched by email
- a `crm_name` equal to the company property `account_manager`

Company search shows only companies that pass the same rule.

## 5. Rules for each feature

### Prepare reply

1. Reads the client's category from HubSpot. No category means general text only.
2. **Get skill** loads the writing skill: the `all` text, then the text for the category.
3. **RAG search** finds up to 6 passages for the note, subject and first 1,200 characters of the email.
4. The AI writes one draft. It is told to use only the facts given, and to list missing facts.
5. The draft is not shown when it holds something like a password or card number.
6. Warnings are shown for missing facts, for unfilled [brackets], and when no knowledge was found.

There are no built-in rules about topics or prices. Put your own rules in the skill.

### RAG

| Item | Value |
| --- | --- |
| Passage size | One heading, up to about 1,200 characters |
| Document size | Up to 200 passages at a time |
| Embedding | `openai/text-embedding-3-small`, 1,536 numbers, through OpenRouter |
| Store | Supabase with pgvector |
| Search | By meaning (cosine distance) and by words (Postgres full text), 30 from each |
| Joining the lists | Reciprocal rank fusion: each list adds 1 / (60 + place) |
| Limit by meaning | Similarity of at least 0.25 |
| When embeddings fail | Search by words only |

The search compares the question with every passage of the category. This is exact, and suits some thousands of passages. For far more, add a pgvector index.

### Client summary

- Uses the 8 newest emails with that person (date, direction, subject, Gmail's short preview) and the 10 newest HubSpot notes.

### Company search

- Shows up to 5 companies. An exact name or domain comes first.
- When nothing is in HubSpot, or the search starts with `web:`, it searches the internet.
- **Confirmed** means the company's own site links to the system. **Likely** means a job page points to it. **Mentioned** means another page says so.

### Schedule

- Reads up to 6 future times, within 180 days. A time without a time zone is marked "check the time zone".
- The event ID is made from the person, conversation and start time, so the same invite cannot be created twice.
- **Suggest free times** offers three slots on working days, 9:00 to 17:00, at most two a day. Colleagues' calendars are checked too.
- The invite is created without a click only when the client plainly accepts exactly one offered time, the person is still free, and all guests are allowed by `SEND_ONLY_TO`. Otherwise it is shown under Needs you.

### Time clash

- A meeting with anyone outside `COMPANY_DOMAIN` counts as a client call and is never moved.

### Follow up

- 1 to 5 emails (default 4), 1 to 14 working days apart (default 3), up to 40 active for each person.
- Text with [brackets] or over 2,500 characters cannot be started.

| What happens | What the assistant does |
| --- | --- |
| The client finished it | Marks it done |
| A clear no | Stops |
| Passed to someone else, or any other reply | Shows it under Needs you |
| Out of office | Waits until the client is back |
| The address does not work | Stops |
| You write in the conversation | Pauses |
| The client writes in another conversation | Shows it under Needs you |
| A send may have failed | Never tries again by itself. Asks you to check the Sent folder |

### Morning summary and tasks

- Off until the person turns it on. Reads inbox conversations from the last 3 days where someone else wrote last. Leaves out newsletters and automatic mail.
- A task closes when the person replies in that conversation.

## 6. Hourly check

The panel starts one timer for each person, `hourlyCheck`, when it is first needed. In order, it handles follow-ups, offered times, tasks and the morning summary. It stops starting new work after 5 minutes. A lock keeps two checks from running together. **Check for replies now** does the same by hand.

## 7. Where information is kept

| Information | Where |
| --- | --- |
| People, skills, knowledge with embeddings | Supabase |
| Run log: person, action, status, company ID, AI cost. No email text | Supabase, `assistant_runs` |
| Settings, follow-ups, open tasks, last summary | The person's own Google script storage. Finished follow-ups go after 90 days |
| Successful n8n runs | Not saved |
| Failed n8n runs | Saved by n8n, and **they can hold email text**. Set how long n8n keeps them, and who can open them |

The AI requests for writing ask OpenRouter for providers that keep no data (`zdr`, `data_collection: deny`). The embedding request asks for providers that do not collect data (`data_collection: deny`). It holds your note, the subject and the start of the client's email. The internet search sends only the company name or website to the search model.

## 8. Google permissions

| Permission | Why |
| --- | --- |
| `openid`, `userinfo.email` | Sign-in |
| `gmail.addons.*` | The open email and the draft |
| `gmail.readonly` | Client summary, replies to follow-ups, morning summary |
| `gmail.send` | Approved follow-ups, hand over, requests to move a meeting, the morning summary |
| `calendar.events`, `calendar.freebusy` | Invites and free times |
| `tasks` | Google Tasks |
| `script.external_request` | Calls to n8n |
| `script.scriptapp` | The hourly timer |

## 9. Time limits

Google stops a button click after 30 seconds. Keep each answer under 25. AI requests stop after 9 to 20 seconds, and the embedding request after 6.

## 10. Add a feature

1. Add the action to `teams` in the Front door Settings node.
2. For a task that needs no company records, add it to the `helper` list in **Decide**, and to **Build request** and **Check answer** in the AI helper. For anything else, add a workflow and a branch in the Front door.
3. Return `status`, `message` and `sections` or `data`.
4. Add the button and its function in `Code.gs`.
5. Add a test in `tests/` and run `npm test`.
