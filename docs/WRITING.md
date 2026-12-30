# Writing rules

How to write Colada's docs. The introduction and the features on the home page come from the [README](../README.md), and don't have to follow these.

1. **Open with what it does.** A page's first sentence says what the thing does, or what a guide builds. On an SDK page, code comes within two sentences.

2. **Say what code is for.** The line before an example gives its job, as "To X:" where that reads well. The line after explains anything it uses that the reader hasn't seen, such as "`alertDesk` is your own code for messaging the desk."

3. **Show what comes back when the reader couldn't guess it.** A subscription's messages need showing, and a list of rows doesn't. A guide ends by running what it built.

4. **"You" is the reader.** Colada, the app, and Restate do everything else, and "clients" are whatever calls the app. There's no "we" or "I".

5. **A heading is a verb for something you do, and a noun for something you look up.** A step in a guide is "Start Materialize and Restate", and a section to look up is "Failures".

6. **Say when a guarantee doesn't hold.** Put it on the page of the thing it's about, right after the guarantee, with what to do about it. Never say "exactly once".

7. **Say what goes wrong.** A limit says what happens when you reach it, such as "The most subscriptions open at once. Any more fail." A "has to" says why, unless that's plain SQL or Kubernetes.

8. **Say what's missing where the reader would look for it.** Use "yet", and say what to do until then, such as "There's no plain HTTP API yet, so clients use GraphQL until there is." It gets no section of its own, and no date.

9. **Explain only Colada's words and the durable execution ones.** Each gets one sentence, once. Other pages link to it.
