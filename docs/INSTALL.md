# Install guide, step by step

Everything is done in your web browser. There is nothing to install on your computer, and no `npm` command to run.

You copy the files from this repository into three services:

| Files | Where they go |
| --- | --- |
| `database/` | Supabase |
| `n8n/` | n8n |
| `apps-script/` | Google Apps Script |

**To get the files:** on the main page of this repository, click **Code**, then **Download ZIP**, and unzip it.

## Before you start

You need these accounts:

- [ ] Google Workspace, with admin rights or the help of your admin
- [ ] n8n, on an address that starts with `https://`
- [ ] Supabase
- [ ] HubSpot
- [ ] OpenRouter, with some credit

Keep a private note for the values you collect. Do not save keys in this repository or send them by chat or email.

---

## Step 1. Create the database

1. Sign in to Supabase and create a new project. Wait until it is ready.
2. Open **SQL Editor** and start a new query.
3. Open `database/schema.sql` on your computer, copy all of it, paste it in and click **Run**.
4. Open `database/sample-data.sql`. Change the two made-up people to your own team. Leave the skill text as it is for now. Paste it into a new query and click **Run**.
5. In the project settings, copy two values to your private note: the **project URL** and the **service role key** (Supabase may call it a secret key).

**Check:** the Table Editor shows four tables that start with `assistant_`, and `assistant_skills` has one row.

## Step 2. Get the HubSpot token

1. In HubSpot, create a private app or service key that can only read.
2. Give it these three permissions and no others:
   - `crm.objects.contacts.read`
   - `crm.objects.companies.read`
   - `crm.objects.owners.read`
3. Copy the token to your private note.
4. Optional: create these company properties. If you use other names, change them in the workflows.

   | Property | What it does |
   | --- | --- |
   | `account_manager` | Gives a person access to a client they do not own |
   | `product_category` | Chooses extra skill text and knowledge for the client |
   | `products`, `hr_system` | Shown in Company search |

## Step 3. Get the OpenRouter key

1. In OpenRouter, create an API key. Set a spending limit on it.
2. Copy it to your private note.

One key covers everything: writing, the RAG embeddings and the internet search.

## Step 4. Add the three keys to n8n

In n8n, open **Credentials** and create these. The names are only for you, but these names match the notes in the workflows.

| Name | Type to choose | What to fill in |
| --- | --- | --- |
| Supabase | Supabase API | Host: the project URL. Service Role Secret: the service role key |
| HubSpot | Header Auth | Name: `Authorization`. Value: `Bearer ` and then the HubSpot token |
| OpenRouter | Header Auth | Name: `Authorization`. Value: `Bearer ` and then the OpenRouter key |

There is one space between `Bearer` and the key.

## Step 5. Import the workflows

1. In n8n, create a new workflow. Open the menu with three dots and choose **Import from File**.
2. Import `n8n/workflows/1-find-client-and-access.json` and save it.
3. Do the same for files 2 to 9, in number order, each in its own workflow.
4. Import `n8n/run-by-hand/rag-add-knowledge.json` too.

## Step 6. Connect each workflow

Open the workflows one at a time. Each has a yellow note that says what to do.

1. **Choose the credentials.** Web request nodes that need one show its name under the node, such as "Credential to choose: Supabase".
2. **Fill in the Settings node** in these four workflows. Replace `https://YOUR-PROJECT.supabase.co` with your project URL:
   - 2 Get skill
   - 3 RAG search
   - 9 Front door
   - RAG add knowledge
3. **In 9 Front door**, also change `example.com` in `company_domains` to your email domain. Leave `google_client_ids` for Step 11.
4. **Check the links between workflows.** Open each Execute Workflow node and choose the workflow with the same name from the list:

   | In this workflow | Check these nodes |
   | --- | --- |
   | 4 Prepare reply | Get skill, RAG search |
   | 7 Company search | Web company check |
   | 9 Front door | AI helper, Company search, Find client and access, Client summary, Prepare reply |

5. Save every workflow.

## Step 7. Add your knowledge (RAG)

1. Open **RAG add knowledge** and then the node **Your document**. It holds a short example.
2. Click **Execute workflow** to test it. The last node should show the title and `passages: 2`.
3. Put your own document in: a title, a category (`all` for every client) and the text. Use headings that start with `##`.
4. Click **Execute workflow** again. Repeat for each document.

Then delete the example, if you do not want it, in the `assistant_knowledge` table. More about this is in [Skills and RAG](SKILLS-AND-RAG.md).

## Step 8. Publish the workflows

1. Publish workflows 1 to 9 **in number order**. n8n refuses to publish a workflow before the ones it uses.
2. Do not publish the two in `run-by-hand`.
3. In **9 Front door**, open the Webhook node and copy the **Production URL**. It ends in `/webhook/gmail-assistant`.

## Step 9. Create the Google project

1. Open Google Cloud and create a new project.
2. Open the consent screen settings and choose **Internal**. This keeps the app inside your company.
3. In the API library, turn on **Gmail API**, **Google Calendar API** and **Google Tasks API**.
4. Copy the **project number** from the project's main page. It is the number, not the name.

## Step 10. Create the Gmail panel

1. Open script.google.com and create a new project. Give it your app's name.
2. Open **Project Settings** (the gear):
   - Turn on **Show "appsscript.json" manifest file in editor**.
   - Under Google Cloud Platform project, click **Change project** and enter the project number. Do this now, because changing it later breaks the connection to n8n.
3. Go back to the **Editor**:
   - Open `Code.gs`, delete what is there, and paste in all of `apps-script/Code.gs`.
   - Open `appsscript.json`, delete what is there, and paste in all of `apps-script/appsscript.json`.
4. In `appsscript.json`, change these lines:

   | Line | Change it to |
   | --- | --- |
   | `https://n8n.example.com/webhook/` | Your n8n address, ending in `/webhook/` |
   | `"name"` | Your app's name |
   | `"logoUrl"` | A public https link to a small square picture |
   | `"primaryColor"` | Your colour |

5. Save both files.
6. In **Project Settings**, under **Script Properties**, add:

   | Property | Value |
   | --- | --- |
   | `N8N_URL` | The Production URL from Step 8 |
   | `COMPANY_DOMAIN` | Your email domain, such as `example.com` |
   | `SEND_ONLY_TO` | Your email domain too, while you test. Without it, follow-ups can go to clients straight away |

## Step 11. Connect the panel to n8n

1. In Apps Script, click **Deploy**, then **Test deployments**, then **Install**.
2. Close and reopen Gmail. Click the new icon on the right side and approve the permissions.
3. Click **Check connection**. The first time, it shows "Setup is not finished" and a client ID. This is expected.
4. Copy that ID into `google_client_ids` in the Settings node of **9 Front door**. Save and publish it again.
5. Click **Check connection** again. It should say **Connected**.

## Step 12. Test it

- [ ] Prepare reply on a client email gives a draft with sources, and nothing is sent
- [ ] A question that is not in your knowledge says that more information is needed
- [ ] A person with access `own` is refused another person's client
- [ ] An email from a colleague shows no Prepare reply button
- [ ] Schedule shows the right time for a client in another time zone
- [ ] A follow-up to a colleague arrives, and a reply stops the rest
- [ ] "Last check" on the home screen changes by itself within about an hour. This shows that the hourly timer works
- [ ] With the Front door unpublished, the panel shows a clear message

## Step 13. Give it to your team

1. In Apps Script, click **Deploy**, **New deployment**, and choose **Add-on**. Copy the deployment ID.
2. In Google Cloud, turn on the **Google Workspace Marketplace SDK**.
3. In its App Configuration, choose **Private**. Check this carefully, because it cannot be changed later. Paste in the deployment ID and add every address from `oauthScopes` in `appsscript.json`.
4. Fill in the Store Listing and publish.
5. In the Google Admin console, install the app for the people or group you choose.
6. Add each person to the `assistant_users` table in Supabase.
7. When you are ready for follow-ups to reach clients, delete `SEND_ONLY_TO` from the Script Properties.
8. Uninstall your test deployment, so that you do not see two icons.

---

## Update it later

| To change | Do this |
| --- | --- |
| How emails are written | Edit the text in `assistant_skills`. The next email uses it |
| What the assistant knows | Run **RAG add knowledge** with the same title. It replaces the old version |
| An n8n workflow | Edit, save and publish it |
| The Gmail panel | Save the code, then click **Deploy**, **Manage deployments**, edit the existing one and choose **New version** |

For the panel, do not choose "New deployment" for an update. It gives a new ID and can switch off timers that are running.

If something does not work, see [Troubleshooting](TROUBLESHOOTING.md).

## For n8n servers with a command line

This replaces Step 5 and keeps the links between workflows. It also replaces any workflow that has the same ID.

```bash
n8n import:workflow --separate --input=n8n/workflows
n8n import:workflow --separate --input=n8n/run-by-hand
```
