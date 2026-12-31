# Writing rules

How to write Colada's docs. The introduction and the features on the home page come from the [README](../README.md), and don't have to follow these. Each feature has a short name, and then a line that starts with a verb, such as "Run your code when a streaming view changes."

1. **Open with the whole, then its parts.** A page's first sentence says what the thing is or does, or what a guide builds. Its parts come after, such as "Colada runs an app on Kubernetes, as three services". On an SDK page, code comes within two sentences. A page keeps to its subject, so one about writing an app links to Deployment, and doesn't deploy the app.

2. **Say what code is for.** The line before an example gives its job, as "To X:" where that reads well. The line after explains anything it uses that the reader hasn't seen, such as "`alertDrivers` is your own code for messaging the drivers near an area."

3. **Show what comes back when the reader couldn't guess it.** A subscription's messages need showing, and a list of rows doesn't. A guide shows what each stage of the app does.

4. **"You" is the reader.** Colada, the app, and the platforms it uses do everything else, and "clients" are whatever calls the app. There's no "we" or "I".

5. **A heading is a verb for something you do, and a noun for something you look up.** A step in a guide is "Show drivers a live map", and a section to look up is "Failures". If one of a page's headings is a question, all of them are, as on the Overview.

6. **Say when a guarantee doesn't hold.** Put it on the page of the thing it's about, right after the guarantee, with what to do about it. Never say "exactly once".

7. **Say what goes wrong.** A limit says what happens when you reach it, such as "The most subscriptions open at once. Any more fail." A "has to" says why, unless that's plain SQL or Kubernetes.

8. **Say what's missing where the reader would look for it.** Use "yet", and say what to do until then, such as "There's no plain HTTP API yet, so it serves queries and subscriptions as GraphQL." It gets no section of its own, and no date.

9. **Explain only Colada's words and the durable execution ones.** Each gets one sentence, once. Other pages link to it.

10. **Use one verb where one will do.** An app "lists" its views. It isn't "made up of" them.

11. **Name the thing.** If a reader could ask "which one?" or "what do you mean?", say what you mean. Write "the database that an app uses", not "what an app runs on". Words such as "what", "thing", "work", and "part" often hide a name.

12. **Say who does what, in the active voice.** The subject is the thing you're explaining, and the verb says what it does. Write "`api` exposes each query to clients", not "clients use each query by the name you give it there". Write "the connector lost a connection", not "a connection was lost". A sentence that ends in "there" or "it" usually needs a noun.

13. **Leave another product's setup to its own docs.** Say what Colada expects of it, in a line or a short list, such as "Transaction isolation is strict serializable, which is the default."

14. **Write a product's name only in code.** Colada will support more than one of each, so prose says "the streaming database" and "the durable execution platform". Where a fact is only true of one product, use its name from `colada.config.ts`, such as "`restate` took 16 MB and refused 32 MB." Only the Overview's list of what is supported today names them all.

15. **Use one example, that anybody would understand.** Every page uses the ride share app. Where a page starts from it, say what happens in it before what the app does, such as "People ask for a ride, and a driver nearby picks them up."

16. **Say it once.** Cut a sentence that repeats the introduction, the paragraph before, or the picture below it.
