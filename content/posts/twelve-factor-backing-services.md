---
title: '12 factors: swap the database without changing the code'
date: 2026-12-07
description: 'Factor IV of the Twelve factors in practice series: why the database, the cache and the queue are attached resources, swapped by changing only the config, in a PHP app.'
translationKey: twelve-factor-backing-services
series: ['Twelve factors in practice']
series_weight: 4
tags: ['Architecture', 'PHP']
---

Picture a PHP app with the database address written in a file. It works fine for months. Then one day the database server has a hardware problem, and the team needs to bring up a new one from last night's backup. The new database is ready in minutes. The app is not: someone has to find every place that points at the old server, edit the code, review it and deploy again, while the site is down.

The database was never the hard part. The hard part was that the app was welded to one specific database.

This is the fourth article in the **Twelve factors in practice** series. The [first one](/posts/twelve-factor-codebase/) covered factor I, codebase. The [second one](/posts/twelve-factor-dependencies/) covered factor II, dependencies. The [third one](/posts/twelve-factor-config/) covered factor III, config, and put addresses and passwords in environment variables. Now it is time for factor IV, **backing services**: why the database, the cache and the queue are resources the app plugs into, and how to swap one of them by changing only the config, in plain PHP.

## Before we start: three words

- **Backing service:** a service the app uses over the network as part of its normal work. A database, a cache, a queue, a mail server, object storage.
- **Resource handle:** the address the app uses to reach that service, usually a URL with the credentials inside, such as `DATABASE_URL`. It lives in the config, not in the code.
- **Attach and detach:** point the app at a service, or stop pointing at it, by changing only that handle.

## What factor IV says

The original text says the app should treat backing services as **attached resources**. Each one is reached through a URL or another locator stored in the config, and the code makes **no distinction** between a service the team runs and one a third party runs.

In practice, a deploy should be able to swap a local MySQL for a managed MySQL from a cloud provider, or a local mail server for a mail service on the internet, **without any change to the code**. Only the handle in the config changes.

The original text also tells a short story. The database misbehaves because of a hardware issue. Someone starts a new database, restored from a recent backup. The old one is detached, the new one is attached, and again, the code does not change. That is exactly the story from the opening of this article, with a happy ending.

An analogy helps. Think of a lamp and the wall sockets in a house. The lamp is the app. The socket is the database. When you move the lamp to another room, you do not open it and solder a new cable to the wall. You pull the plug and push it into another socket. The lamp does not know, and does not care, which socket it is in.

![Diagram: one deploy of the app in the centre, with arrows to four backing services: a Postgres database, a Redis cache, a mail service and object storage. Each arrow is labelled with a URL, and each URL is a resource handle that lives in the config](/images/posts/twelve-factor-backing-services/attached-en.svg)

## What is a backing service, and what is not

The test question is simple: **does the app reach this over the network, and can its address change from one deploy to another without a code change?**

| Backing service (over the network, attached by config) | Not a backing service |
| --- | --- |
| Postgres, MySQL, Redis, Memcached | A Composer package (that is factor II) |
| RabbitMQ or another queue | Routes, form rules, table names (internal config, factor III) |
| A mail server or a mail API | A file the process writes on its own disk |
| Object storage, a payment API | The PHP runtime itself |

The left column has one thing in common: the app talks to it through an address. The right column is either part of the build, part of the code, or something local to the process.

## Local or third party, the code does not care

A Postgres running in Docker on a laptop and a managed Postgres in production are the same kind of thing for the app: an address with a user and a password.

A very common mistake is to write that difference into the code:

```php
<?php
// Wrong way: the code knows which deploy it is in.
if (getenv('APP_ENV') === 'production') {
    $host = 'db.prod.internal';
} else {
    $host = 'localhost';
}
```

It looks harmless, but the distinction is still baked into the code. A new environment, like a staging server or a second region, means a new `if` and a new deploy. The right way is one single connection path, and a different handle in each deploy.

## The handle: a URL in the config

Factor III used split variables, like `DB_HOST` and `DB_PASSWORD`. That still works for factor IV. Another common shape, used in the original text and by platforms like [Heroku](https://www.heroku.com/) (a hosting platform that runs apps without managing servers), is a single URL with the whole handle inside:

```text
DATABASE_URL=postgres://app:secret-a@127.0.0.1:55432/app
```

Read from left to right, it says: the protocol is `postgres`, the user is `app`, the password is `secret-a`, the host is `127.0.0.1`, the port is `55432` and the database is called `app`. The advantage is that the whole handle travels together. When the password changes or the database moves, one variable changes.

In PHP, the `parse_url()` function already splits a URL into its parts. The lab for this article has a small function for that, plus the `env_required()` function from factor III, which stops the app at startup when a variable is missing:

```php
<?php
function parse_resource_url(string $url): array
{
    $parts = parse_url($url);
    if ($parts === false || !isset($parts['scheme'])) {
        fwrite(STDERR, "Config error: invalid resource URL\n");
        exit(1);
    }

    return [
        'scheme' => $parts['scheme'],
        'host'   => $parts['host'] ?? '',
        'port'   => isset($parts['port']) ? (int) $parts['port'] : null,
        'user'   => isset($parts['user']) ? urldecode($parts['user']) : null,
        'pass'   => isset($parts['pass']) ? urldecode($parts['pass']) : null,
        'path'   => ltrim($parts['path'] ?? '', '/'),
    ];
}

function load_config(): array
{
    return [
        'database' => parse_resource_url(env_required('DATABASE_URL')),
        'cache'    => parse_resource_url(env_required('CACHE_URL')),
    ];
}
```

With the parts in hand, the connection with [PDO](https://www.php.net/manual/en/book.pdo.php) (the PHP database layer) only builds the DSN, the string the driver uses to open the connection:

```php
<?php
$db  = $config['database'];
$dsn = sprintf('pgsql:host=%s;port=%d;dbname=%s', $db['host'], $db['port'] ?? 5432, $db['path']);
$pdo = new PDO($dsn, $db['user'], $db['pass'] ?? '');
```

One detail: if the password has characters like `@` or `:`, they need to be encoded in the URL (`@` becomes `%40`), and that is why the function uses `urldecode()`.

Anyone using [Hyperf](https://hyperf.wiki/) (a PHP framework for long-running, high-performance services) already follows this idea. The database config file reads everything from the environment, in split variables:

```php
<?php
// config/autoload/databases.php
return [
    'default' => [
        'driver'   => env('DB_DRIVER', 'pgsql'),
        'host'     => env('DB_HOST', '127.0.0.1'),
        'port'     => env('DB_PORT', 5432),
        'database' => env('DB_DATABASE', 'app'),
        'username' => env('DB_USERNAME', 'app'),
        'password' => env('DB_PASSWORD'),
    ],
];
```

This snippet is only an illustration; the lab did not run Hyperf. URL or split variables, the point is the same: the handle is config, not code.

## The lab: attach the first database

The lab for this article started two Postgres databases and two Redis caches with [Docker Compose](https://docs.docker.com/compose/) (a tool that starts several containers from one file). Call them database A, database B, cache A and cache B. Each one has its own address and its own password. Then it ran a small PHP app, with no framework, that reads only two variables: `DATABASE_URL` and `CACHE_URL`.

First, with nothing set, the app refused to start, just like in factor III:

```text
$ php src/app.php status
Config error: required environment variable DATABASE_URL is not set
[exit 1]
```

Then the test attached database A and cache A, wrote a note and saved a value in the cache:

```text
$ export DATABASE_URL=postgres://app:secret-a@127.0.0.1:55432/app
$ export CACHE_URL=redis://127.0.0.1:56379

$ php src/app.php status
database: postgres 127.0.0.1:55432/app
cache: redis 127.0.0.1:56379
password length=8

$ php src/app.php write "hello from A"
saved note id=1 on postgres 127.0.0.1:55432/app

$ php src/app.php cache-set greeting hello
cache set greeting=hello via redis 127.0.0.1:56379
```

Notice that `status` shows the host and the port, but only the **length** of the password. The same habit from factor III: addresses can show up in logs, secrets cannot.

## Swap only the cache

Next, the test changed only `CACHE_URL`, pointing it at cache B:

```text
$ CACHE_URL=redis://127.0.0.1:56380 php src/app.php cache-get greeting
cache get greeting=MISS via redis 127.0.0.1:56380

$ CACHE_URL=redis://127.0.0.1:56380 php src/app.php list
notes on postgres 127.0.0.1:55432/app:
1	hello from A
```

The new cache is empty, so the value was not there (a *miss*). The note, however, is still in database A, because the database handle did not change. Pointing back at cache A, the value `hello` was still there.

The lesson: **each backing service is its own resource**. Swapping the cache does not move the database, and the other way around. The test also compared a hash (a fingerprint of the file's content) of every PHP file before and after, and none of them changed.

## Swap the database: restore and attach

Now the story from the original text, run for real. First, the test pointed `DATABASE_URL` at database B, which was empty. The app worked, but listed no notes. Database A was untouched, still holding `hello from A`.

Then it made a backup of database A with `pg_dump` (the Postgres tool that exports a database to a file) and restored it into database B with `psql` (the Postgres command line client):

```text
$ docker compose exec -T db-a pg_dump -U app -d app --no-owner --no-acl --clean --if-exists > outputs/db-a.dump.sql
$ docker compose exec -T db-b psql -U app -d app -v ON_ERROR_STOP=1 -q < outputs/db-a.dump.sql
```

With the backup in place, the same app, with the same code, attached to database B:

```text
$ DATABASE_URL=postgres://app:secret-b@127.0.0.1:55433/app php src/app.php list
notes on postgres 127.0.0.1:55433/app:
1	hello from A
```

The note written on A is now read from B. Between the two runs, the only thing that changed was one environment variable.

![Diagram: the same build on both sides. On the left, DATABASE_URL points at database A, which holds the note hello from A. On the right, only the URL changed, and it points at database B, restored from a backup of A, with the same note. The code did not change](/images/posts/twelve-factor-backing-services/swap-en.svg)

## What breaks when the address is in the code

The lab also has a script written the wrong way, with the address and the password inside the file:

```php
<?php
// Wrong way: the database address and password are written in the code.
$pdo = new PDO('pgsql:host=127.0.0.1;port=55432;dbname=app', 'app', 'secret-a');
```

With `DATABASE_URL` pointing at database B, this script ignored the variable and kept writing to database A:

```text
$ DATABASE_URL=postgres://app:secret-b@127.0.0.1:55433/app php src/01-hardcoded.php write "written by hardcoded script"
hardcoded saved note id=2 on 127.0.0.1:55432
```

That is a quiet bug: the team thinks the app moved to the new database, but part of it is still writing to the old one.

Then the test stopped database A, simulating the broken server from the opening. The hardcoded script failed right away:

```text
$ php src/01-hardcoded.php list
PHP Fatal error:  Uncaught PDOException: SQLSTATE[08006] [7] connection to server at "127.0.0.1", port 55432 failed: Connection refused
[exit 255]
```

The app that reads the URL, already pointed at database B, kept working:

```text
$ DATABASE_URL=postgres://app:secret-b@127.0.0.1:55433/app php src/app.php list
notes on postgres 127.0.0.1:55433/app:
1	hello from A
```

To fix the first script, someone has to edit the code and deploy it again. To fix the second, there was nothing to fix.

## Where the handle lives in real platforms

On hosting platforms, this is how things already work. Heroku, for example, [puts the database address in `DATABASE_URL`](https://devcenter.heroku.com/articles/provisioning-heroku-postgres) when a database is attached, and can promote another database to be the main one by changing that variable and restarting the app. The Heroku docs also warn that this URL can change at any time, when a password is rotated or a server is recovered. That is why the app reads the handle at startup and never copies it into the code.

In Docker and Kubernetes, the idea is the same as in factor III: one image, and the handles come in as environment variables when the container starts.

## A caution about swapping engines

Factor IV promises swaps **with the same protocol**: one Postgres for another Postgres, one Redis for another Redis, one mail server for a mail service that speaks the same protocol. The examples in the original text stay on that line.

Swapping Postgres for MySQL is a different story. The driver changes, the DSN changes and some SQL can change too. The URL is still in the config, but there is real work in the code. Factor IV removes the friction of changing **where** the service is, not of changing **what** the service is.

## How to tell if your project follows factor IV

A few quick questions:

- Does the app reach the database, the cache, the queue and the mail service through config, never through addresses written in the code?
- Can the same build point at another database by changing only `DATABASE_URL` (or the equivalent variables)?
- Is there any `if` in the code that picks a host based on the environment?
- If the database had to be replaced today, could a new one, restored from a backup, be attached without a deploy?
- Are the cache and the database independent, so that one can be swapped without touching the other?
- Can the app log where it is connected (host and port) without leaking the password?

If any answer is "no", that is a good place to start. And here the ownership angle from factor III gets stronger. When every backing service is a handle in the config, moving a database, rotating a password or recovering from a broken server becomes a routine operation for the team, not a hunt through the code under pressure.

## Next article

The next article in the series covers factor V, **build, release, run**: why turning code into a running app should happen in three separate stages, and what goes wrong when they get mixed up.

## Glossary

- **Backing service:** a service the app uses over the network as part of its normal work, like a database, a cache, a queue, mail or object storage.
- **Resource:** one distinct backing service attached to a deploy. Two databases count as two resources.
- **Resource handle:** the address and credentials the app uses to reach a resource, often a URL like `DATABASE_URL`.
- **Attach and detach:** point the app at a resource, or stop pointing at it, by changing only the handle in the config.
- **DSN:** the string a database driver uses to open a connection, like `pgsql:host=...;port=...;dbname=...`.
- **Backup and restore:** export a database to a file, and load that file into another database.
- **Cache miss:** when the value is not in the cache, so the app has to fetch or compute it again.
- **Hash:** a short fingerprint of a file's content. If one character changes, the hash changes.

## Sources

- [The Twelve-Factor App: IV. Backing services](https://12factor.net/backing-services)
- [The Twelve-Factor App: III. Config](https://12factor.net/config)
- [PHP: parse_url](https://www.php.net/manual/en/function.parse-url.php)
- [PHP: PDO_PGSQL DSN](https://www.php.net/manual/en/ref.pdo-pgsql.connection.php)
- [Heroku: Provisioning Heroku Postgres](https://devcenter.heroku.com/articles/provisioning-heroku-postgres)
- [Hyperf: database quick start](https://hyperf.wiki/3.1/#/en/db/quick-start)
- [Docker Compose: set environment variables](https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/)
- [PostgreSQL: pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html)
