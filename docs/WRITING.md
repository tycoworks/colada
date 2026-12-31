# Writing rules

How to write Colada's docs. The introduction and the features on the home page come from the [README](../README.md), and don't have to follow these.

1. **Open with the whole, then its parts.** A page's first sentence says what the thing is or does, or what a guide builds. Its parts come after, such as "Colada runs an app on Kubernetes, as three services". On an SDK page, code comes within two sentences.

2. **Say what code is for.** The line before an example gives its job, as "To X:" where that reads well. The line after explains anything it uses that the reader hasn't seen, such as "`alertDesk` is your own code for messaging the desk."

3. **Show what comes back when the reader couldn't guess it.** A subscription's messages need showing, and a list of rows doesn't. A guide ends by running what it built.

4. **"You" is the reader.** Colada, the app, and Restate do everything else, and "clients" are whatever calls the app. There's no "we" or "I".

5. **A heading is a verb for something you do, and a noun for something you look up.** A step in a guide is "Start Materialize and Restate", and a section to look up is "Failures".

6. **Say when a guarantee doesn't hold.** Put it on the page of the thing it's about, right after the guarantee, with what to do about it. Never say "exactly once".

7. **Say what goes wrong.** A limit says what happens when you reach it, such as "The most subscriptions open at once. Any more fail." A "has to" says why, unless that's plain SQL or Kubernetes.

8. **Say what's missing where the reader would look for it.** Use "yet", and say what to do until then, such as "There's no plain HTTP API yet, so it serves queries and subscriptions as GraphQL." It gets no section of its own, and no date.

9. **Explain only Colada's words and the durable execution ones.** Each gets one sentence, once. Other pages link to it.

10. **Use one verb where one will do.** An app "lists" its views. It isn't "made up of" them.

11. **Name the thing.** If a reader could ask "which one?" or "what do you mean?", say what you mean. Write "the database that an app uses", not "what an app runs on". Words such as "what", "thing", "work", and "part" often hide a name.

12. **Say who does what, in the active voice.** The subject is the thing you're explaining, and the verb says what it does. Write "`api` exposes each query to clients", not "clients use each query by the name you give it there". Write "the connector lost a connection", not "a connection was lost". A sentence that ends in "there" or "it" usually needs a noun.

13. **Leave another product's setup to its own docs.** Say what Colada expects of it, in a line or a short list, such as "Transaction isolation is strict serializable, which is the default." Only a guide gives the commands, so that a reader has something to run it on.
