# Settings

## Gmail panel: Script Properties

In Apps Script, under Project Settings.

| Name | Needed | What it does |
| --- | --- | --- |
| `N8N_URL` | Yes | Production address of the Front door |
| `COMPANY_DOMAIN` | Advised | Your email domain, or several with commas. If missing, the panel uses the domain of the person using it |
| `APP_NAME` | No | Name shown in the panel. Default: SideAssist |
| `LOGO_URL` | No | Public https link to a wide logo for the home screen |
| `ICON_URL` | No | Public https link to a small icon for each screen |
| `SEND_ONLY_TO` | No | Domains or addresses that **automatic** email and invites may reach, with commas. Missing or `*` means everyone |
| `SENDING_ON` | No | `no` stops all automatic follow-ups and invites at once. The morning summary a person sends to themselves still arrives |

`SEND_ONLY_TO` also decides who a follow-up can be started for. Invites and messages that a person sends with a click are not limited by it.

## Gmail panel: each person

Zoom link, Zoom or Google Meet, name in emails, morning summary on or off, and its time. They are kept in the person's own Google script storage. The admin and n8n cannot see them.

## n8n: Settings node in Front door

| Name | What it does |
| --- | --- |
| `supabase_url` | Your Supabase address |
| `company_domains` | Email domains that may use the assistant |
| `google_client_ids` | Client IDs of your panel |
| `teams` | Which teams can use each feature. `all` is only a team name here |

## n8n: Settings node in Prepare reply

| Name | What it does |
| --- | --- |
| `model` | The AI model on OpenRouter |
| `skill_name` | Which writing skill to use |
| `category_property` | HubSpot company property that holds the client's category |

## n8n: Settings nodes for skills and RAG

**Get skill**, **RAG search** and **RAG add knowledge** each need your `supabase_url`. The RAG settings are explained in [Skills and RAG](SKILLS-AND-RAG.md).

The other workflows have the model name inside their "Build" and "Check systems" nodes.

## People: `assistant_users`

| Column | What to put |
| --- | --- |
| `email` | Work email in small letters |
| `name` | Name used at the end of drafts |
| `team` | A team from the `teams` setting |
| `access` | `all` for every client, `own` for their clients only |
| `crm_name` | Exactly the value used for them in the HubSpot property `account_manager`. Each person needs a different one |
| `active` | `false` removes access |

**Setting `active` to `false` does not stop follow-ups that are already running.** They are saved in the person's own Google account. Ask them to stop their follow-ups first, or use `SENDING_ON`.

## Writing skill and knowledge

See [Skills and RAG](SKILLS-AND-RAG.md).
