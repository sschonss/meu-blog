---
title: '12 factors: processes that keep nothing'
date: 2027-01-04
description: 'Factor VI of the Twelve factors in practice series: why an app should run as stateless processes, what breaks when sessions or files live in memory or on local disk, and why sticky sessions only hide the problem, in plain PHP.'
translationKey: twelve-factor-processes
series: ['Twelve factors in practice']
series_weight: 6
tags: ['Architecture', 'PHP']
---

A customer logs in to a small online shop. The next click shows the login page again. One more click, and the customer is logged in. Then logged out. Then logged in. Nothing crashed, no error message, and the password was right every time. The app just seems to forget, and then remember, who the customer is.

This kind of bug is confusing because it depends on *which copy* of the app answered. While the app runs as a single process, everything works. The day the app grows to two processes, or moves to a platform that starts and stops copies all the time, the hidden assumption breaks: the app was keeping the customer's data inside itself.

This is the sixth article in the **Twelve factors in practice** series. The [first one](/posts/twelve-factor-codebase/) covered factor I, codebase. The [second one](/posts/twelve-factor-dependencies/) covered factor II, dependencies. The [third one](/posts/twelve-factor-config/) covered factor III, config. The [fourth one](/posts/twelve-factor-backing-services/) covered factor IV, backing services. The [fifth one](/posts/twelve-factor-build-release-run/) covered factor V, build, release, run. Now it is time for factor VI, **processes**: why the app should run as one or more processes that keep nothing, and where the data should live instead.

## Before we start: six words

- **Process:** a running copy of the program. If the same app is started three times, there are three processes. Each one has its own memory.
- **Stateless:** keeps nothing that the next request will need. Each request carries, or can find, everything needed to answer it.
- **Session:** the data that says "this browser is logged in as this customer", kept between one click and the next. The browser only keeps a small ID, in a *cookie*.
- **Load balancer:** the piece in front of the processes that receives every request and picks which process answers it.
- **Round robin:** the simplest way to pick: one request to the first process, the next to the second, then back to the first, and so on.
- **Sticky session:** a load balancer setting that always sends the same browser to the same process.

## What factor VI says

The original text says the app is executed as **one or more processes**. A simple app on a developer's machine may be one process. In production, a deployment usually has many processes, on one machine or spread across several.

The key rule is that these processes are **stateless and share nothing**. Any data that needs to persist must be stored in a **stateful backing service**, typically a database. This is the same idea as [factor IV](/posts/twelve-factor-backing-services/): the things the app depends on are attached resources, reached over the network.

The original text is clear about the two places where state tends to hide:

- **Memory and local disk** of a process should never be used to store data that a future request may need. With many processes of each type running, there is no chance that a future request will be handled by the same process.
- They can still be used as a **brief, single-transaction cache**. For example, downloading a big file, working on it and storing the result in the backing service. The app must never assume that something cached in memory or on disk will be there for a future request, because many kinds of restarts (a deploy, a change of config, a move to another machine) clear the local state.

It also talks about **sticky sessions**, where the load balancer sends every request of one user to the same process. The text calls this a violation of the factor and strongly discourages it: session state is a good candidate for a store that offers time expiration, such as Memcached or Redis.

An analogy helps. Think of a bank with several tellers. If each teller writes the customer's balance on a notepad that only that teller can read, the balance is right only when the customer happens to go back to the same teller. If every teller reads and writes the same central ledger, it does not matter which teller is free. The tellers can go home, new tellers can arrive, and the balance is still there.

![Diagram: a browser sends requests to a load balancer that uses round robin. The login request goes to process a, which saves the session in its own memory and answers logged in. The next click goes to process b, whose memory is empty, and it answers not logged in with status 401](/images/posts/twelve-factor-processes/stateful-en.svg)

## Where state hides in PHP

PHP developers meet this factor more often than they think, because the common ways of keeping state are exactly the ones the factor warns about.

**Sessions in files.** By default, PHP sessions are stored as files on the local disk of the server. With one server, this works. With two servers behind a load balancer, each server has its own folder, and the login exists on only one of them.

**Uploads on local disk.** A form saves the uploaded receipt in a folder like `storage/uploads`. The next request asks for the receipt and may land on another server, where the folder does not have it.

**Memory in long-running workers.** In classic PHP, every request starts from zero, so a variable does not survive from one request to the next. With long-running workers, such as [Hyperf](https://hyperf.wiki/) (a PHP framework built for services that stay in memory), [Swoole](https://www.swoole.com/) or Laravel Octane, the process stays alive, and a variable or a static property *does* survive between requests. That is great for speed, and it is also a new place where state can hide without anyone noticing.

The lab for this article tested each of these situations. Before the results, here is the lab.

## The lab: one small app, several processes

The lab has a small web app in plain PHP. No framework and no Laravel. The app can:

- log a customer in (`POST /login`), which creates a session and sends the session ID in a cookie;
- say if the customer is logged in (`GET /me`);
- save and list notes of the logged-in customer (`/notes`);
- save and read an uploaded receipt (`/receipt`).

Every answer says which process served it, in the field `served_by`.

Each app process is a small long-running server, also written in plain PHP, so that memory survives between requests, like in a Hyperf or Swoole worker. In front of the processes there is a tiny load balancer, written in plain PHP too, that sends requests in round robin. An environment variable, `STATE_STORE`, chooses where the sessions, notes and receipts live:

```text
STATE_STORE=memory   an array in the memory of this process
STATE_STORE=disk     files in this process's own folder
STATE_STORE=redis    Redis, a backing service shared by every process
```

[Redis](https://redis.io/) is an in-memory data store, often used for sessions and caches. Here it stands for "the shared place outside the processes". The lab ran on one machine, with ports on the loopback address. To imitate separate machines, each process got its **own** disk folder.

## One process: everything works

The first test ran a single process, with the state in its memory:

```text
POST /login                  {"served_by":"a","login":"ok"}  [HTTP 200]
POST /notes                  {"served_by":"a","notes":["buy coffee"]}  [HTTP 200]
POST /notes                  {"served_by":"a","notes":["buy coffee","call the bank"]}  [HTTP 200]
POST /receipt?name=receipt-42.txt {"served_by":"a","saved":"receipt-42.txt"}  [HTTP 201]
GET /me                      {"served_by":"a","logged_in":true,"user":"customer","notes":2}  [HTTP 200]
GET /receipt?name=receipt-42.txt {"served_by":"a","receipt":"receipt-42.txt","content":"total 42.00"}  [HTTP 200]
```

The customer logged in, saved two notes and a receipt, and found everything again. This is the trap: on a developer's machine, with one process, keeping state inside the process looks perfectly fine.

## Two processes: the app forgets half the time

Then the test started a second process and put the load balancer in front, still with the state in memory:

```text
POST /login                  {"served_by":"b","login":"ok"}  [HTTP 200]
POST /notes                  {"served_by":"a","error":"not logged in"}  [HTTP 401]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":0}  [HTTP 200]
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":0}  [HTTP 200]
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
10 of 20 requests found the login
```

The login was saved in process `b`. The next request, the first note, went to process `a`, which had never seen this session, and answered "not logged in". After that, the answers alternate: logged in, logged out, logged in, logged out. Of 20 requests with the same cookie, **10 found the login and 10 did not**. This is the bug from the opening of the article.

The same test with the state on local disk gave the same result:

```text
POST /login                  {"served_by":"b","login":"ok"}  [HTTP 200]
POST /receipt?name=receipt-42.txt {"served_by":"a","saved":"receipt-42.txt"}  [HTTP 201]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":0}  [HTTP 200]
GET /receipt?name=receipt-42.txt {"served_by":"a","receipt":"receipt-42.txt","content":"total 42.00"}  [HTTP 200]
...
10 of 20 requests found the login
files on disk:
storage/a/files/receipt-42.txt
storage/b/sessions/74000d2ba1ea9ce4.json
```

The list of files shows the problem clearly. The session file is in the folder of `b`, and the receipt is in the folder of `a`. Each one exists in only one place.

### The exception: one shared disk

Local disk is not always wrong. If all processes run on the same machine and use the same folder, they see the same files. The test pointed both processes at one shared folder:

```text
POST /login                  {"served_by":"b","login":"ok"}  [HTTP 200]
POST /receipt?name=receipt-42.txt {"served_by":"a","saved":"receipt-42.txt"}  [HTTP 201]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":0}  [HTTP 200]
GET /receipt?name=receipt-42.txt {"served_by":"a","receipt":"receipt-42.txt","content":"total 42.00"}  [HTTP 200]
...
20 of 20 requests found the login
```

All 20 requests found the login. This is why file sessions work for years on a single server. But the app now depends on something it does not control: that every process shares the same disk. The day the app runs on two servers, or on a platform that gives each copy its own temporary disk, the result goes back to 10 of 20.

## Sticky sessions: hiding the problem

A common fix is to turn on sticky sessions in the load balancer. The balancer gives each browser a cookie that says which process served it, and sends that browser back to the same process every time. The test turned this on, with the state on each process's local disk:

```text
POST /login                  {"served_by":"b","login":"ok"}  [HTTP 200]
POST /notes                  {"served_by":"b","notes":["buy coffee"]}  [HTTP 200]
proxy pinned this browser to 127.0.0.1:18602
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":1}  [HTTP 200]
...
20 of 20 requests found the login
```

It works: 20 of 20. The customer always talks to `b`, and `b` has the session. Then the test restarted the pinned process:

```text
-- now the pinned process (b) is killed (SIGKILL) and started again
killed b with SIGKILL (pid 3971393)
started b on port 18602 (store: disk, pid 3971501)
   (the local disk of the process survived the restart)
20 of 20 requests found the login
```

Still 20 of 20, because the session was on disk, and the disk survived the restart. Then the pinned process went away for good, as happens in a deploy, when the app scales down, or when a copy moves to another machine with a new disk:

```text
-- now the pinned process (b) goes away for good (deploy, scale down, new machine)
killed b with SIGKILL (pid 3971501)
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
...
0 of 20 requests found the login
```

The balancer moved the browser to `a`, and `a` does not have the session. **0 of 20.** Sticky sessions did not solve the problem. They postponed it until the worst moment: a deploy, when many users are moved at once.

![Diagram: on the left, a browser pinned to process b stays logged in because the session is on the local disk of b. On the right, process b is gone, the browser is moved to process a, whose local disk is empty, and the answer is not logged in with status 401](/images/posts/twelve-factor-processes/sticky-en.svg)

## The fix: move the state to a backing service

The fix is the one the factor describes. The processes stop keeping the data, and a backing service keeps it for all of them. The test switched `STATE_STORE` to `redis` and went back to plain round robin, with no sticky sessions:

```text
POST /login                  {"served_by":"b","login":"ok"}  [HTTP 200]
POST /notes                  {"served_by":"a","notes":["buy coffee"]}  [HTTP 200]
POST /notes                  {"served_by":"b","notes":["buy coffee","call the bank"]}  [HTTP 200]
POST /receipt?name=receipt-42.txt {"served_by":"a","saved":"receipt-42.txt"}  [HTTP 201]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":2}  [HTTP 200]
GET /me                      {"served_by":"a","logged_in":true,"user":"customer","notes":2}  [HTTP 200]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":2}  [HTTP 200]
GET /me                      {"served_by":"a","logged_in":true,"user":"customer","notes":2}  [HTTP 200]
GET /receipt?name=receipt-42.txt {"served_by":"b","receipt":"receipt-42.txt","content":"total 42.00"}  [HTTP 200]
20 of 20 requests found the login
keys in Redis:
file:receipt-42.txt
session:2c9ac9ef4583ccdb
```

Now the answers alternate between `a` and `b`, and both say "logged in", with the two notes. **20 of 20.** The receipt saved by `a` was read by `b`. The last lines show where the data lives now: in Redis, not in any process.

The change in the code is small. Each request reads the session from Redis at the start and writes it back at the end, if it changed:

```php
<?php
// Before: the session lives in this process.
$session = $memoryOfThisProcess[$sid] ?? null;

// After: the session lives in a backing service that every process can reach.
$json = redisCommand(['GET', "session:$sid"]);
$session = $json === null ? null : json_decode($json, true);
```

![Diagram: a browser sends requests to a load balancer that uses round robin, which sends them to process a, process b and process c. All three processes read and write the same backing service, Redis, which holds the sessions, notes and receipts of every user](/images/posts/twelve-factor-processes/shared-en.svg)

## Killing and restarting processes

Stateless processes have a second benefit: they can come and go. The test started three processes with Redis and then killed one of them without warning:

```text
GET /me                      {"served_by":"a","logged_in":true,"user":"customer","notes":1}  [HTTP 200]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":1}  [HTTP 200]
GET /me                      {"served_by":"c","logged_in":true,"user":"customer","notes":1}  [HTTP 200]
-- kill process b with SIGKILL
killed b with SIGKILL (pid 3971834)
9 of 9 requests found the login
GET /me                      {"served_by":"a","logged_in":true,"user":"customer","notes":1}  [HTTP 200]
GET /me                      {"served_by":"c","logged_in":true,"user":"customer","notes":1}  [HTTP 200]
-- start b again (a new, empty process)
started b on port 18602 (store: redis, pid 3971914)
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":1}  [HTTP 200]
-- restart every process
9 of 9 requests found the login
GET /notes                   {"served_by":"a","notes":["buy coffee"]}  [HTTP 200]
```

With `b` dead, the balancer skipped it and sent the requests to `a` and `c`, and all of them found the login. The new `b`, started empty, also found it right away. After restarting all three processes, the result was still 9 of 9, and the note was still there.

For comparison, the test restarted a single process that kept the session in memory:

```text
POST /login                  {"served_by":"a","login":"ok"}  [HTTP 200]
GET /me                      {"served_by":"a","logged_in":true,"user":"customer","notes":0}  [HTTP 200]
-- restart the only process (a deploy, a crash, a reboot)
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
```

Even with one process, state in memory is lost on every restart. A deploy logs everyone out.

| Setup | Where the state lives | Requests that found the login |
| --- | --- | --- |
| 1 process | memory of the process | all, until the process restarts |
| 2 processes, round robin | memory of each process | 10 of 20 |
| 2 processes, round robin | local disk of each process | 10 of 20 |
| 2 processes, round robin | one shared disk folder | 20 of 20 |
| 2 processes, sticky sessions | local disk of each process | 20 of 20, then 0 of 20 when the pinned process went away |
| 2 processes, round robin | Redis | 20 of 20 |
| 3 processes, round robin, one killed, all restarted | Redis | 9 of 9 |

## Where this lives in real tools

- In PHP, the session storage can be changed with [`session.save_handler`](https://www.php.net/manual/en/session.configuration.php#ini.session.save-handler). With the `redis` handler, or with a database handler, sessions stop living in local files.
- Hyperf and Swoole keep workers alive, so it is tempting to keep data in memory between requests. Their documentation and ecosystem point to connection pools and external stores, such as Redis, for anything shared.
- Platforms that run containers treat them as disposable. [Kubernetes](https://kubernetes.io/) (a system that runs containers on many machines) can stop and move containers at any time, and the local disk of a container is lost unless a volume is attached.
- For uploaded files, the usual backing service is object storage, such as [Amazon S3](https://aws.amazon.com/s3/). The [fifth article](/posts/twelve-factor-build-release-run/) already mentioned this: files users upload do not belong in the release, and they do not belong on the local disk of a process either.

## Cautions

- **A backing service can fail too.** Moving the state out of the processes adds a dependency over the network. It should be monitored, and it can be made redundant. The benefit is that there is one place to protect, instead of many.
- **Cache is allowed, trust is not.** A process may keep a copy of some data in memory to go faster. It must work correctly if that copy is gone, and it must not be the only copy.
- **Memory leaks matter more in long-running workers.** A worker that stays alive keeps everything it allocated. A small leak that did not matter in classic PHP grows over hours.
- **The lab is small.** It ran on one machine, with a simple proxy and a single Redis with no persistence. Real systems add expiration times, replication and security for the session store.

## How to tell if your project follows factor VI

A few quick questions:

- If the app runs as two processes or on two servers, does a user stay logged in on every click?
- Where are the sessions stored? In local files, in memory, or in a shared store?
- Where do uploaded files go? Can another server, or a new copy after a deploy, read them?
- Does the load balancer use sticky sessions? If yes, what happens to those users during a deploy?
- Does any long-running worker keep data in a variable or static property that a later request needs?
- After a deploy or a restart, are users still logged in, and are their files still there?

If some answers are "no", a good first step is to move the sessions to Redis or to the database. It is usually a config change, and it removes the most visible symptom.

## Next article

The next article in the series covers factor VII, **port binding**: why the app should listen for requests by itself, on a port, instead of depending on a web server injected into it.

## Glossary

- **Process:** a running copy of a program, with its own memory.
- **Stateless:** keeps nothing that a future request will need.
- **Share nothing:** processes do not share memory or local disk with each other.
- **Session:** data kept between the requests of the same browser, such as the login. The browser keeps only an ID, in a cookie.
- **Cookie:** a small piece of data the browser stores and sends back on every request to the same site.
- **Load balancer:** receives requests and picks which process answers each one.
- **Round robin:** sends each request to the next process in a loop.
- **Sticky session:** sends every request of the same browser to the same process.
- **Backing service:** a service the app uses over the network, such as a database, Redis or object storage.
- **Long-running worker:** a process that stays alive and handles many requests, keeping its memory between them.
- **SIGKILL:** a signal that stops a process immediately, without giving it time to save anything.

## Sources

- [The Twelve-Factor App: VI. Processes](https://12factor.net/processes)
- [The Twelve-Factor App: IV. Backing services](https://12factor.net/backing-services)
- [PHP: session configuration](https://www.php.net/manual/en/session.configuration.php)
- [PHP: sessions, custom save handlers](https://www.php.net/manual/en/session.customhandler.php)
- [Redis: documentation](https://redis.io/docs/latest/)
- [Memcached: documentation](https://docs.memcached.org/)
- [Hyperf: documentation](https://hyperf.wiki/)
- [Swoole](https://www.swoole.com/)
- [Kubernetes: Pods](https://kubernetes.io/docs/concepts/workloads/pods/)
- [Amazon S3](https://aws.amazon.com/s3/)
