# Troubleshooting

| What you see | What to do |
| --- | --- |
| "The assistant could not be reached" | Check that n8n is running, the Front door is published, `N8N_URL` is right, and `urlFetchWhitelist` has the same address. If only one feature shows it, that feature took too long |
| "Setup is not finished: N8N_URL is missing" | Add the Script Property |
| "Client ID to add in n8n" | Add the shown ID to `google_client_ids` in the Front door Settings node, and publish |
| "This assistant is only for company accounts" | Add the domain to `company_domains` |
| "You don't have access to the assistant yet" | Add the person to `assistant_users`. If they are there, check the Supabase credential and address |
| "Coming soon for your team" | Add the team to that feature in `teams` |
| "Company access not found" | The person is not the HubSpot owner, and `crm_name` does not match `account_manager` |
| "Client not found in HubSpot" | Link the contact to a company in HubSpot |
| "Something went wrong" | Open the failed run in n8n, Executions |
| "The email writing skill was not found" | Check that `assistant_skills` has an active row with the name in `skill_name` and category `all`, and that Get skill has your Supabase address and credential |
| "Nothing was found in the knowledge base", or "More information is needed" | Add a document about that topic with RAG add knowledge. Then check the Supabase address and credential in RAG search |
| Drafts use passages that do not fit | Raise `min_similarity` in RAG search |
| RAG add knowledge fails at "Turn passages into numbers" | Check the OpenRouter credential and credit |
| "type extensions.vector does not exist" in Supabase | The vector extension is in another schema. In a new project, run `schema.sql` before you turn on extensions by hand |
| "Your recent emails could not be read" | Turn on the Gmail API, or approve the permissions again |
| "Automatic emails to this address are not allowed" | Change `SEND_ONLY_TO` |
| "The hourly timer could not be switched on" | Use "Check for replies now". Check that `script.scriptapp` was approved |
| "Last check" does not change | Pause and resume a follow-up, or save Settings with the summary on |
| n8n will not publish a workflow | Publish the workflows it calls first. The file numbers show the order |
| Two icons in Gmail | Uninstall the test deployment |
| The old panel after an update | Close all Gmail tabs, and check that Manage deployments shows the new version |

For panel errors, open Executions in Apps Script.
