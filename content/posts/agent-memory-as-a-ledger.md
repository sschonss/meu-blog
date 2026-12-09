---
title: 'Curated memory or immutable log? What agent memory can learn from a ledger'
date: 2026-12-08
description: 'A new study says agents that search their own raw event log match or beat specialized memory systems. Why that sounds familiar to anyone who works with payments, and where curated memory still wins.'
translationKey: agent-memory-as-a-ledger
tags: ['AI', 'Architecture']
---

Your AI agent says the team "agreed" to use a certain library. You don't remember agreeing to anything. You ask where that came from, and the agent can only point to a note in its memory: one line, written weeks ago, summarizing a conversation that no longer exists. Was it a decision or just an idea thrown around in a brainstorm? Nobody can check, because the original was thrown away when the summary was written.

That is the problem with memory that only keeps summaries. A summary is a guess about what will matter later. When the guess is wrong, the information is gone.

This article looks at a recent study that tested a different approach: keep every event the agent saw, never edit it, and let the agent search it when a question arrives. The result is good news for anyone who already works with payments, because it is the same idea we use every day there: **the ledger is the truth, and the balance is only a view of it.**

It continues the article [Teach it once: a shared memory for every coding agent on the team](/posts/loom-shared-memory-coding-agents/). That one was about *where* team knowledge lives. This one is about *what shape* the memory should have: a log of events, or a set of summaries.

## Before we start: four words

- **Ledger:** the list of every movement in an account, like a bank statement. Lines are only added. Nobody erases a line.
- **Projection (or view):** something computed from the ledger. The balance is a projection: you add up the lines and get a number. If the number is lost, you compute it again.
- **Event sourcing:** a way of building software where the list of events is what you store, and everything else (balances, reports, screens) is a projection of that list.
- **Immutable log:** a list that only grows. Once an event is written, it is never changed or deleted.

## How payments solved this a long time ago

Think about a bank account. The bank does not store "the balance is 80" and overwrite that number on every purchase. It stores the movements: a deposit of 100, a purchase of 30, a reversal of that purchase, a purchase of 20. The balance is the sum.

This has a few consequences that anyone who works with payments learns early:

- **Mistakes are fixed with new lines.** If a purchase was charged by mistake, nobody edits the purchase. A reversal is added. The history shows both.
- **The balance can always be rebuilt.** If the balance table gets corrupted, you replay the ledger and compute it again.
- **Every number has a source.** When a customer asks "why is my balance 80?", you can show the lines that produce it.
- **The same event never counts twice.** Each movement has an id. If the same message arrives twice, the second one is ignored. This is called idempotency.

Now look at how many agent memory systems work. The agent talks to the user, and something extracts "facts" from the conversation and saves them. Later, a new fact may overwrite the old one. The conversation itself is often discarded. It is the equivalent of a bank that keeps only the balance and throws away the statement.

![Diagram: on the left, a payments ledger with four entries (deposit of 100, purchase of 30, reversal of that purchase, purchase of 20) and the balance of 80 computed from them. On the right, an agent event log with four events (the user says the deploy window is 8am to 2pm, a tool result, the user changes the window to 9am to 3pm, a note) and the memory summary computed from them. In both cases the lines are never edited, and the balance or the summary can be thrown away and rebuilt from the lines.](/images/posts/agent-memory-as-a-ledger/ledger-en.svg)

## What the study found

On December 2, 2026, Arjun Kumar published [The bitter lesson for agent memory](https://hatchery.build/blog/the-bitter-lesson-for-agent-memory) on the blog of [Hatchery](https://hatchery.build/), a company that makes tools to build and benchmark agent memory systems. The post started a big discussion on [Hacker News](https://news.ycombinator.com/item?id=50779419), with more than 600 points.

The title refers to a famous essay, [The Bitter Lesson](http://www.incompleteideas.net/IncIdeas/BitterLesson.html), which argues that general methods like search and learning end up beating systems built with a lot of hand-made human knowledge. The question of the study was: does this also hold for agent memory?

The setup was deliberately simple. No step to extract facts, no step to consolidate them later. The agent's history was kept as an event log in [SQLite](https://www.sqlite.org/), and the agent got tools to search it with full-text search ([FTS5](https://www.sqlite.org/fts5.html)) and to run read-only SQL queries on it. That was the whole memory system.

They compared it with specialized memory systems on five public memory benchmarks. Some of the results reported in the article:

- On DolphinBench (600 tasks), the raw log approach scored **85.7% at a cost of $4.73**. A specialized memory system scored 84.0% at $11.84, and [Mem0](https://mem0.ai/), a popular memory layer for agents, scored 70.7% at $96.21.
- On LongMemEval V1 it led with 94.6% and 92.2% on the two sizes tested. On LongMemEval V2 it did not win: 79.8%, close behind another system at 81.2% that also searches raw transcripts.
- Results improved with stronger models. The bigger the history, the bigger the gain: on the largest test (10 million tokens of conversation), moving to a stronger model went from 53.2% to 67.0%. The article explains that stronger models write better SQL queries.
- On a benchmark about learning across sessions, the raw log roughly doubled the score of an agent with no memory. Adding a "wiki" that the agent rewrites between tasks helped smaller models, but the gain disappeared on the strongest models.

The author's summary is that searching the raw log "beats or matches" specialized systems in all major memory benchmarks and scales with model intelligence.

Two notes of caution, for honesty. Some of the competitor numbers in the charts are self-reported by those vendors, and the study was published by a company that sells benchmarking for memory systems. Also, the design proposed at the end of the article was not implemented or measured there; the author says that is for a future essay. Worth reading the original before quoting the numbers.

## Why summaries lose information

The central argument of the article is about *when* you compress information.

A memory that extracts facts at the moment of the conversation has to guess which questions will come later. It writes "the user prefers short answers" and drops the rest. If, months later, the question is about something it dropped, there is nothing to search.

Searching the log works the other way around. Nothing is compressed in advance. When the question arrives, the agent looks for exactly what that question needs. The article calls this deferring compression until query time.

The article has a good concrete example. In one task, an agent has to compute a statistic over product prices in a database. The trap: after a migration, the table has three price columns, and only one is correct. A mid-sized model with notes from a wiki used four queries and still got it wrong, because the notes had not saved which column to use after the migration. A stronger model searched the raw log for "electronics price", found the events around the migration, read them, and answered with a single correct query.

It is the same reason a payments team keeps the statement. The balance tells you "80". Only the statement tells you that one purchase was reversed, when, and why.

## The design: one log, many views

The article proposes a memory built as layers of views over one immutable event log. It compares this with a computer's memory: a small, fast cache at the top, a large, slower disk at the bottom.

- **L0, hot cache:** small facts already inside the context. Zero hops. Example: the user's timezone, needed every time the agent books a meeting. Each fact keeps a reference to the event it came from.
- **L1, index:** summaries of episodes and pointers into the log. One hop. Like the index of a book: it does not have the content, it tells you which page to open.
- **L2, event log:** every event, append only. The source of truth. Unlimited, and the slowest to search.

![Diagram: three layers of agent memory, from top to bottom. L0, the hot cache, holds small facts already in the context, zero hops, each one pointing to the event it came from. L1, the index, holds summaries and pointers into the log, one hop. L2, the event log, holds every event, append only, the source of truth. The agent checks L0 first, then L1, then searches L2 if needed. Arrows on the right show that L1 and L0 are rebuilt from L2. A side note says that curated, human-reviewed entries, like a shared team memory, also live in the top layers as views.](/images/posts/agent-memory-as-a-ledger/layers-en.svg)

The part that matters most is what happens when something changes. In the article's example, if the user moves to another city, the cached location is invalidated and linked to the new event. Nothing is overwritten in the log. In payments terms: the balance changes because a new line arrived, not because someone edited the number.

If you build something like this, the discipline from payments applies almost word for word:

1. **Never edit an event.** A correction is a new event ("the deploy window is now 9am to 3pm"), and the views follow.
2. **Give every event an id and an order.** If the same event is recorded twice (a retry, a crash in the middle), it must count once. And "which came last" must have a clear answer.
3. **Every view points to its source.** A fact in the cache says which event produced it. When the agent says "we agreed", it can show the line.
4. **Views can be thrown away.** If a summary is wrong or the summarizing logic improves, delete it and rebuild from the log. That is the big advantage: you can change your mind about how to summarize, because the original is still there.

## Where curated memory still wins

None of this means curated memory is a mistake. The article itself says that searching the log for every question may not be practical, especially when latency matters. And on HN, the author added that even the layered design still feels "too engineered" to him. Curated memory still wins in several places:

- **Context budget.** The context window is small and expensive. A short, reviewed fact costs a few words. Searching a large log costs time and tokens on every question.
- **Latency.** In a chat with a person waiting, zero hops beats a search. That is exactly why the article keeps an L0 layer.
- **Small, stable facts.** "The deploy window is Monday to Friday" does not need to be rediscovered from history every time.
- **Knowledge reviewed by people.** A raw log records everything, including the ideas that were thrown away. Comments on HN described exactly that: a brainstorm in January treated as a decision in May. A curated entry is different: someone decided it is true. That has a value the log alone does not have.
- **Smaller models.** In the study, the wiki between tasks helped smaller and mid-sized models. If the agent runs on a small model, the curated layer is support it still needs.
- **What you do not store cannot leak.** More on that in the next section.

This also explains how the two ideas fit. The shared memory from the [previous article](/posts/loom-shared-memory-coding-agents/) holds short, operational answers and paths to tools and docs. In the ledger model, it is a view: the top layer, reviewed by people, fast to read. What changes is the attitude. The curated memory is not the source of truth. It is a view that should be able to say where it came from, and that can be rebuilt when it goes out of date.

## The risks: a log that never forgets

A log that keeps everything also keeps what it should not.

**Secrets.** Agents run commands and read files. A token printed in a terminal, a password in a config file, a connection string in an error message: all of that lands in the log. In a summary, it would probably be dropped. In an immutable log, it stays forever, available to anyone who can search it. The fix is to clean before writing: detect and mask secrets *before* the event goes into the log, not after.

**Personal data.** A customer's name, a document number, a home address mentioned in a conversation. Privacy laws give people the right to have their data deleted. But the log is, by definition, something you do not delete. How do you reconcile the two? A few common techniques, in plain language:

- **Redaction before writing.** Replace sensitive values with a placeholder (`[card number]`) before saving. The event still says "the user sent a card number", but not which one.
- **Crypto-shredding.** Encrypt each person's data with their own key, and keep the keys separate. When that person asks to be forgotten, you delete the key. The lines are still in the log, but nobody can read them anymore. It is like a safe deposit box where you destroy the only key: the box is there, the content is unreachable.
- **Retention.** Decide how long each kind of event lives. "Raw conversations for 90 days, then only the reviewed summary stays" is a valid policy. An immutable log does not have to mean an eternal log.
- **TTL on views.** TTL (time to live) is an expiry date. A fact in the cache can expire on its own and be rebuilt from the log, if the log still allows it. This keeps old facts from living forever in the fast layer.

**Access.** If the log has everything, the question "who can search it?" becomes an architecture decision, not a detail. In payments nobody gives every system read access to the whole ledger. The same care applies here: separate logs per user or per team, and limit which agent can query which log.

Notice that these are the cases where curated memory has an advantage: what never went in does not need to be deleted.

## How to start

If you are designing a memory for agents, a few questions to ask before choosing a tool:

- Is the original event kept, or only what was extracted from it?
- When the memory states something, can it show where that came from?
- If the summarizing logic changes, can the summaries be rebuilt?
- Are secrets masked before they are written?
- Is there a retention policy, and a way to forget one person?
- Which facts are reviewed by people, and which were only inferred by the agent?

A simple first step: next to the curated memory you already have, keep the raw history of the sessions, with secrets masked and an expiry date. Then make every curated entry point to the event that gave rise to it.

## Conclusion

The study suggests something payments teams have known for a long time: summaries are useful, but they are not the truth. The truth is the list of events, and everything else is a view of it. Keep the log, build summaries on top of it, and treat each summary as something that can be thrown away and rebuilt.

Curated memory does not go away. It becomes the fast, reviewed layer at the top, which is exactly the role it plays best. And the log needs the same care a ledger needs: masked secrets, retention, a way to forget, and controlled access.

## Glossary

- **Ledger:** the list of every movement in an account. Only grows.
- **Projection / view:** something computed from the events, like a balance or a summary. Can be rebuilt.
- **Event sourcing:** storing the events as the source of truth and deriving everything else from them.
- **Immutable log:** a list of events that is never edited.
- **Idempotency:** the property that processing the same event twice gives the same result as processing it once.
- **Full-text search:** searching for words inside a large amount of text, like a search engine does.
- **Context window:** how much text the model can read at once in a conversation.
- **Redaction:** replacing a sensitive value with a placeholder before saving.
- **Crypto-shredding:** making data unreadable by deleting the key that encrypts it.
- **TTL (time to live):** an expiry date for a piece of data.

## Sources

- [The bitter lesson for agent memory](https://hatchery.build/blog/the-bitter-lesson-for-agent-memory), Arjun Kumar, Hatchery, December 2, 2026
- [Hacker News discussion](https://news.ycombinator.com/item?id=50779419)
- [The Bitter Lesson](http://www.incompleteideas.net/IncIdeas/BitterLesson.html)
- [SQLite FTS5](https://www.sqlite.org/fts5.html)
- [Mem0](https://mem0.ai/)
- [Teach it once: a shared memory for every coding agent on the team](/posts/loom-shared-memory-coding-agents/)
