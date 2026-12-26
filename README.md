# SideAssist for Gmail

A side panel for Gmail that helps client-facing teams reply, schedule, follow up and manage tasks without leaving the inbox.

The panel is a Google Workspace add-on written in Apps Script. The AI and HubSpot work runs in your own n8n. Drafts follow your own **email writing skill** and use facts from your own **RAG knowledge base**. A person approves what clients receive.

![A client email open in the inbox, with the draft reply shown in the side panel](docs/images/2-draft-ready.png)

*The pictures on this page are illustrations drawn from the panel code with made-up people and companies. Gmail's own styling looks a little different.*

## What it does

| Feature | What happens |
| --- | --- |
| **Prepare reply** | Writes a draft with your email writing skill and facts from your RAG knowledge base. Shows the sources. You edit it and press Send |
| **Client summary** | Sums up recent emails and HubSpot notes: where things stand, open items, what you wait for, next step |
| **Company search** | Looks in HubSpot, then on the internet, and tries to find which HR system the company uses |
| **Schedule** | Reads meeting times from the email, converts time zones, shows free or busy, and sends the invite |
| **Suggest free times** | Puts three free times in a reply. If the client clearly accepts one, the invite is created |
| **Time clash** | Never moves client calls. Finds a new time for an internal meeting, or asks its organizer to move it |
| **Follow up** | Writes 1 to 5 emails. You approve the set once, and it stops or pauses when the client replies |
| **Home screen** | Shows what needs you, what is running, paused and finished |
| **Morning summary** | Today's meetings and what to do, with Google Tasks that close when you reply |
| **Notes to actions** | Turns meeting notes into Google Tasks. You tick the ones to keep |

<details>
<summary><b>More pictures</b></summary>

**A client email is open**
![The panel buttons beside an open client email](docs/images/1-client-email.png)

**Client summary and Schedule**
![The client summary card and the schedule card](docs/images/3-summary-and-schedule.png)

**Follow up and the home screen**
![The follow-up card and the home screen](docs/images/4-follow-up-and-home.png)

</details>

## How it works

```mermaid
flowchart LR
  A[Gmail side panel<br>Apps Script] -- signed Google token<br>+ request --> B[n8n Front door]
  B --> C[(Supabase<br>people, skills, RAG, run log)]
  B --> D[HubSpot<br>read only]
  B --> E[OpenRouter<br>AI models, embeddings]
  B -- status + result --> A
  A --> F[Your own Gmail,<br>Calendar and Tasks]
```

1. You click a button in the panel. It sends the request to one n8n address, with Google's signed proof of who you are.
2. n8n checks the proof, your company domain, the client ID, your account and your team.
3. For client features, n8n checks in HubSpot that you may see that client.
4. n8n sends back a result. Everything that touches mail, calendar or tasks happens in your own Google account.

## How emails are written

| Part | What it does |
| --- | --- |
| **Email writing skill** | A plain text guide that tells the AI how to write: answer first, one clear next step, warm tone, and what to do for a problem, a delay or a no. You can read it in [`skills/client-email-writer.md`](skills/client-email-writer.md) and change it in one table |
| **RAG knowledge base** | Your own documents, split into passages and searched by meaning and by words. The best passages go to the AI, and the draft names them as sources |

The skill decides *how* to write, and the RAG gives *what* is true. Read more in [Skills and RAG](docs/SKILLS-AND-RAG.md).

## Safety

- Replies are never sent automatically. The panel opens a draft and you press Send.
- Follow-ups are sent only after you approve the full set.
- Every draft shows its sources, and says when a fact is missing.
- HubSpot is only read, never changed.
- Text inside emails is treated as content, not as instructions.
- One setting stops all automatic follow-ups and invites: `SENDING_ON` = `no`.

> **Before you start:** once a person clicks Start, follow-ups can go to **any** address. While you test, set `SEND_ONLY_TO` to your own domain. See [Settings](docs/CONFIGURATION.md).

## What you need

- Google Workspace, with an admin who can install an add-on
- n8n on a public https address. The files were tested on version 2.50
- A Supabase project, for the people list, the skills and the RAG knowledge base
- HubSpot, with a read-only access token
- An OpenRouter account, for the AI models and the embeddings

## Install

Everything is done in your web browser. There is nothing to install on your computer. The [step-by-step install guide](docs/INSTALL.md) explains each step in detail:

1. **Database:** create a Supabase project and run `database/schema.sql`, then `database/sample-data.sql`.
2. **HubSpot:** create a token that can only read contacts, companies and owners.
3. **OpenRouter:** create an API key with a spending limit.
4. **Keys:** save the three keys as credentials in n8n.
5. **Workflows:** import the files from `n8n/workflows` in number order.
6. **Connect:** choose the credentials and fill in the Settings nodes.
7. **RAG:** add your documents with the workflow *RAG add knowledge*.
8. **Publish:** publish workflows 1 to 9 in number order, and copy the Webhook address.
9. **Google Cloud:** create a project, choose Internal, and turn on the Gmail, Calendar and Tasks APIs.
10. **Gmail panel:** create an Apps Script project, paste in the two files from `apps-script`, and add the Script Properties.
11. **Connection:** install the test version and click **Check connection**.
12. **Test:** go through the checklist.
13. **Team:** publish it as a private add-on in your Google Workspace.

## What is in this repository

| Folder | What it holds |
| --- | --- |
| `apps-script/` | The Gmail panel: `Code.gs` and `appsscript.json` |
| `n8n/workflows/` | Nine workflows, numbered in the order to import and publish |
| `n8n/run-by-hand/` | *RAG add knowledge*, and a test workflow |
| `skills/` | The email writing skill |
| `database/` | Tables for Supabase, the RAG search, and starter data |
| `docs/` | [Install guide](docs/INSTALL.md), [skills and RAG](docs/SKILLS-AND-RAG.md), [settings](docs/CONFIGURATION.md), [full specification](docs/SPECIFICATION.md), [troubleshooting](docs/TROUBLESHOOTING.md) |
| `tests/` | Automatic tests, [for developers only](tests/README.md) |

## Known limits

- The hourly check runs once an hour, so an email can leave up to an hour after its planned time.
- Automatic emails go out Monday to Friday, 7:00 to 19:00 in the sender's time zone. Public holidays are not skipped.
- Automatic emails are plain text, without the Gmail signature.
- **Follow up** uses short built-in writing rules, not the skill or the RAG.
- The panel is made for Gmail on the web. It was not tested on mobile.

## Credits

Special thanks to **Arijeet Das** and **Nihal Gupta** for their help and guidance on this project.

## Licence

[MIT](LICENSE). You may use, change and share this code, also in commercial work, if you keep the licence text.

---

This is an independent project. It is not made or endorsed by Google, HubSpot, n8n, Supabase, OpenRouter or Zoom. Their names belong to their owners.
