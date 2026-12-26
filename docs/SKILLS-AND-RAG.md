# How emails are written: skills and RAG

When you click **Prepare reply**, two parts work together:

| Part | Question it answers | Where it is kept |
| --- | --- | --- |
| **Writing skill** | *How* should we write? | Table `assistant_skills` |
| **RAG knowledge base** | *What* do we know? | Table `assistant_knowledge` |

```mermaid
flowchart LR
  A[Client email<br>+ your note] --> B[Client category<br>from HubSpot]
  B --> C[Get skill<br>how to write]
  B --> D[RAG search<br>facts and sources]
  C --> E[AI writes<br>the draft]
  D --> E
  E --> F[You edit it<br>and press Send]
```

## The email writing skill

A skill is a plain text guide for the AI. The included one, `client-email-writer`, is in [`skills/client-email-writer.md`](../skills/client-email-writer.md). It covers:

- what to do before writing: find what the client needs, and list every question
- how to build the email: answer first, then what they need, then one next step
- the tone, the length, and the phrases to leave out
- common situations: a question, a problem, a delay, a request, a no, an upset client, good news
- a last check before the draft is shown

**To change it,** edit `skill_text` in the `assistant_skills` table. The next email uses the new text. You do not change or publish a workflow.

**To add rules for one group of clients,** add a row with the same `name` and that group's `category`. Its text is added after the general text.

**To use another skill,** add a row with a new `name`, and change `skill_name` in the Settings node of Prepare reply.

This is also the place for your own company rules. For example, if some topics should always be answered by a person, write that in the skill and tell the AI to use status `missing_facts` for them.

## The RAG knowledge base

RAG means that the AI looks things up in your own documents before it writes. This is what happens:

**When you add a document** (workflow *RAG add knowledge*)
1. The text is split into passages, at each heading and at about 1,200 characters.
2. Each passage is turned into an embedding, a list of numbers that stands for its meaning.
3. The passages are saved. A document with the same title and category is replaced.

**When you prepare a reply** (workflow *RAG search*)
1. Your note, the subject and the start of the client's email become one question.
2. The question is turned into an embedding too.
3. The database searches in two ways: by meaning and by words. Passages that do well in both come first.
4. The best 6 passages go to the AI, each with its title and heading.
5. The draft shows these as **Sources**, so you can check them.

If the embedding service does not answer, the search uses words only. If nothing fits, the panel warns you or says which information is missing.

### Tips for good results

- Use clear headings that start with `##`. They are shown as the source.
- Let each part make sense by itself. Avoid "see above".
- Write the words your clients use, not only your internal terms.
- Add the questions clients really ask, with the approved answers.
- Do not add passwords, or information about one client that another client must not see.

### Settings

In the Settings node of **RAG search**:

| Name | Default | What it does |
| --- | --- | --- |
| `embedding_model` | `openai/text-embedding-3-small` | Must be the same in *RAG add knowledge*. After a change, add all documents again |
| `passages` | 6 | How many passages the AI gets, 1 to 10 |
| `min_similarity` | 0.25 | Raise it if passages do not fit the question. Lower it if good passages are missed |

The table holds embeddings of 1,536 numbers. A model with another size needs a change in `database/schema.sql` and in both workflows.

The word search is for English. For another language, change `'english'` in `database/schema.sql`.

## Follow-up emails

**Follow up** uses its own short writing rules, which are in the AI helper workflow, node **Build request**. It does not use the skill or the RAG. It works from the open email, your goal and note, and the last meeting.
