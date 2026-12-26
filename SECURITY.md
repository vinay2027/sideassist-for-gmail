# Security

## Report a problem

Please do not open a public issue for a security problem. Use **Report a vulnerability** on the Security tab of this repository.

## Before you use this with real clients

- Keep all keys in n8n credentials. The Supabase service role key can read and change your whole database, so never put it in the panel.
- Leave row level security on for all four tables. `schema.sql` turns it on and gives browsers no access.
- Set how long n8n keeps failed runs, and who can open them. They can hold email text.
- Use a HubSpot token with read scopes only.
- Test with `SEND_ONLY_TO` set to your own domain.

## Known points

- The sign-in is checked with Google's `tokeninfo` address. For heavy use, check the token signature inside n8n instead.
- **Web company check** opens public websites found by a search. It refuses private-looking addresses by name, but it does not check where a name leads. Do not run n8n where it can reach private systems without a password.
- There are no built-in rules about topics, prices or promises. People must read every draft. Put your own rules in the writing skill.
- **RAG search** gives the same knowledge to everyone who may use Prepare reply. Do not add information about one client that another client must not see.
