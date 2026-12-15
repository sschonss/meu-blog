---
title: '12 factors: build, release, run, and a way back'
date: 2026-12-14
description: 'Factor V of the Twelve factors in practice series: why turning code into a running app takes three separate stages, and how that makes rollback a one-line operation, in plain PHP.'
translationKey: twelve-factor-build-release-run
series: ['Twelve factors in practice']
series_weight: 5
tags: ['Architecture', 'PHP']
---

A deploy goes wrong on a Friday evening. The team wants to go back to the version that was running in the morning. Then comes the uncomfortable question: where is that version? The server folder is the result of a `git pull`, a `composer install` that ran at some point, and a quick fix that someone edited by hand last week. "The morning version" is not a thing anyone can point at. It is a memory.

This is the fifth article in the **Twelve factors in practice** series. The [first one](/posts/twelve-factor-codebase/) covered factor I, codebase. The [second one](/posts/twelve-factor-dependencies/) covered factor II, dependencies. The [third one](/posts/twelve-factor-config/) covered factor III, config. The [fourth one](/posts/twelve-factor-backing-services/) covered factor IV, backing services, and showed how to swap a database by changing only a URL. Now it is time for factor V, **build, release, run**: why putting an app in production should happen in three separate stages, and how that gives you a real way back.

## Before we start: five words

- **Build:** the step that turns the code into something ready to run. In PHP, it means installing the dependencies and preparing the files (for example, compiling the stylesheet). The result is also called a build.
- **Release:** a build plus the config of one deploy. It is a complete package, ready to start.
- **Run:** starting the app's processes from a release.
- **Rollback:** going back to a previous release.
- **Immutable:** something that cannot be changed after it is created. To change it, you create a new one.

## What factor V says

The original text says the code becomes a running deploy through **three stages**:

1. The **build stage** converts the code, at a specific commit, into an executable bundle: it fetches the dependencies and compiles what needs compiling.
2. The **release stage** takes that build and combines it with the deploy's config. The result has both and is ready to run immediately.
3. The **run stage** starts the app's processes from a chosen release.

The factor asks for a **strict separation** between them. A direct consequence is that it should be impossible to change the code while the app is running, because there is no way to send that change back to the build stage.

The original text adds two more rules. First, every release has a **unique ID**, such as a timestamp or a number like `v100`. Second, releases are an **append-only ledger** (a list where you only add new lines): a release cannot be changed after it is created, and any change creates a new one. It also says the run stage should have as few moving parts as possible, because it can happen at night after a server reboot, with nobody from the team around. The build can be complicated, because a developer is watching it.

An analogy helps. Think of a frozen meal. The factory cooks it (build). Before shipping, someone puts the right sauce sachet for that customer in the box (release: meal plus sauce). The customer heats it and eats (run). Nobody cooks in the customer's kitchen. And if today's meal is bad, the customer does not wait for the factory to cook again: they take yesterday's box, which is still in the freezer.

![Diagram: four boxes in a row. A code box (one commit) points to 1. build (install, compile), then 2. release (build plus config), then 3. run (start processes). A config box, which changes on each deploy, points into the release stage. Notes under the stages: build is slow and can fail but a developer watches it, a release never changes after it is created, and run has as few moving parts as possible](/images/posts/twelve-factor-build-release-run/stages-en.svg)

## The mixed way, and what goes wrong

A very common way to deploy PHP is to log in to the server and run a few commands inside the live folder:

```bash
cd /var/www/app
git pull
composer install --no-dev
sudo systemctl restart php-fpm
```

It works, and for a small project it can work for years. But the three stages are all mixed in the same folder, at the same time, on the machine that serves the users:

| What happens | Where it happens | The problem |
| --- | --- | --- |
| Download of dependencies (build) | On the production server | If the package registry is down, the deploy fails. If it is down on the restart at night, the app does not come back |
| Config next to the code (release) | In a file that lives only on that server | There is no record of which config went with which code |
| Quick fix edited in place (code) | In the live folder | The next `git pull` can refuse to run or erase the fix, and no one knows what is really running |
| Going back (rollback) | `git checkout`, then `composer install` again | It is a new build, done under pressure |

The lab for this article tested each of these. Before the results, here is the lab.

## The lab: a small deploy tool in plain PHP

The lab has a tiny PHP app and a small command line tool, `ship`, written in plain PHP too. No framework and no Laravel. The app has its own Git history, with three commits:

```text
cb994cc v1: hello and price with tax
4e7f292 v2: add /discount
743cad6 v3: change return type of withTax (bug)
```

The third commit has a bug on purpose, to test the way back. The app has one dependency, [ramsey/uuid](https://github.com/ramsey/uuid) (a library that generates unique IDs), installed by [Composer](https://getcomposer.org/) (the PHP dependency manager). Its `composer.lock` is in the repository, as factor II asked.

The tool has one command per stage:

```text
ship build <commit>             code -> build
ship release <commit> <config>  build + config -> release
ship activate <release>         point "current" at a release
ship rollback                   point "current" at the release before
ship run                        start the app from "current"
ship verify                     check that releases were not changed
```

Everything ran with the [PHP built-in server](https://www.php.net/manual/en/features.commandline.webserver.php) (a small web server that comes with PHP) and no Docker. It is a teaching tool. It shows the idea, and does not replace a real deploy tool.

## Stage 1: build

The first test ran the build for the first commit:

```text
$ bin/ship build cb994cc
built cb994cc in 0.4s, 199 files, tree ec3d6b9fea27
```

Inside, the build does what the factor says: it exports the code of that exact commit with `git archive`, runs `composer install --no-dev --classmap-authoritative` (only the production dependencies, with a fast, fixed autoloader), and compiles the stylesheet. The "compile" is simple: the lab removes comments and spaces and puts a fingerprint of the content in the file name, like `app.ee2c7972.css`. The build writes down what it did:

```text
$ cat builds/cb994cc/build.json
{
    "commit": "cb994cc",
    "css": "/assets/app.ee2c7972.css",
    "tree_hash": "ec3d6b9fea270ec87b8ef4f1d9ab1eacced0d901b22c65bbc72fc299c77927b1"
}
```

The `tree_hash` is one fingerprint of all 199 files. Two things the test checked:

**The build is read-only.** The tool removes the write permission from every file. Trying to edit one was refused:

```text
$ echo '// hotfix' >> builds/cb994cc/src/Pricing.php
bash: line 1: builds/cb994cc/src/Pricing.php: Permission denied
```

**The same commit gives the same build.** The test moved the build away, built the same commit again from scratch and compared the two folders with `diff -r`:

```text
$ diff -r /tmp/old-build-cb994cc builds/cb994cc && echo 'identical: no differing files'
identical: no differing files
```

This only works because of factor II. Without the `composer.lock` in the repository, the dependencies could change between two builds of the same commit.

## Stage 2: release

The build knows nothing about production. The release is where the config enters. The test created the first release by joining the build with the production config file from factor III:

```text
$ cat config/prod.env
APP_NAME=shop
GREETING=hello from prod

$ bin/ship release cb994cc config/prod.env
created v1 = build cb994cc + prod.env

$ ls releases/v1
build
config.env
release.json
```

A release is a folder with a **copy** of the build, a copy of the config and a small file with its identity. The ID is a number that only grows (`v1`, `v2`, ...), as the original text suggests:

```text
$ cat releases/v1/release.json
{
    "id": "v1",
    "commit": "cb994cc",
    "config_sha256": "bfa9c70113551d7f41cc3c455b62a2cf34f2a1a3b661ff9e61bec394609a1190",
    "manifest": "00fdc6f40434ce3f13578ef3b3ad5e5437374eca8a6f04f9aeb91da39b04cbc7",
    "created_at": "2026-12-09T20:10:59+00:00"
}
```

The `manifest` is a fingerprint of everything inside the release. Then the test changed **only the config**, making the greeting longer, and created a second release from the same build:

```text
$ bin/ship release cb994cc /tmp/prod-sale.env
created v2 = build cb994cc + prod-sale.env

$ diff -r releases/v1/build releases/v2/build && echo 'build folders identical'
build folders identical

$ diff releases/v1/config.env releases/v2/config.env
2c2
< GREETING=hello from prod
---
> GREETING=hello from prod, december sale
```

This is the key idea of the release stage. **A config change is a new release, not an edit.** The code is the same, byte for byte, and the difference between `v1` and `v2` is one line, recorded and with an ID.

### What if someone changes a release by hand?

Like the build, the release is read-only. But a person with enough access can always change permissions. So the tool has `ship verify`, which compares each release with its manifest. The test unlocked `v1`, added a line to a PHP file, and ran the check:

```text
$ bin/ship verify
v1 CHANGED  manifest 102e9f080a0f
v2 OK       manifest 36f8b99dbdb9
[exit 2]
```

Without the hand edit, the same command shows `OK` for both. Read-only is a guard rail and the manifest is the proof. Together they answer "is what is running really what we released?".

## Stage 3: run

The run stage is the shortest one on purpose. The tool keeps a link called `current` that points at the active release. A link of this kind (a *symlink*) is just a name that points to another folder, like a shortcut. Changing it is a single, atomic step: there is no moment without a current release.

```php
<?php
// ship activate: build a new link next to the old one, then swap them in one step.
symlink("releases/$id", "$root/.current-new");
rename("$root/.current-new", "$root/current");
```

And `ship run` only reads the config of the current release and starts the server. It installs nothing, builds nothing and does not talk to Git:

```php
<?php
// ship run: load the release config and start the app. Nothing else.
foreach (file("$cur/config.env", FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
    [$key, $value] = explode('=', $line, 2);
    putenv("$key=$value");
}
pcntl_exec(PHP_BINARY, ['-S', "127.0.0.1:$port", '-t', "$cur/build/public"]);
```

The test activated `v1`, started the app and asked who it was:

```text
$ bin/ship activate v1
current -> v1 (0.1 ms)
$ curl -s localhost:18080/
{"app":"shop","greeting":"hello from prod","release":"v1","commit":"cb994cc",...}
```

Then it activated `v2` and started again. The answer changed, and the commit did not:

```text
$ bin/ship activate v2
$ curl -s localhost:18080/
{"app":"shop","greeting":"hello from prod, december sale","release":"v2","commit":"cb994cc",...}
```

The app tells which release is serving. In production, this small detail saves a lot of guessing: when a user reports a problem, you know exactly which release they hit.

## The way back: rollback

Now the test that matters. The test built and released the second commit (`v3`, the `/discount` feature) and it worked:

```text
$ curl -s 'localhost:18080/discount?amount=200&percent=25'
{"amount":200,"discounted":150}
```

Then it deployed the third commit, the one with the bug, as `v4`. The usual health check, `/health`, said everything was fine. The real route did not:

```text
$ curl -s -o /dev/null -w 'GET /health -> %{http_code}\n' localhost:18080/health
GET /health -> 200
$ curl -s -o /dev/null -w 'GET /price?amount=100 -> %{http_code}\n' 'localhost:18080/price?amount=100'
GET /price?amount=100 -> 500
```

A side lesson: a health check that only says "the process is up" does not catch a broken route. A good check exercises something the app really does.

Now the way back. The log of the lab had four `build` lines so far (one of them was the repeated build of the first commit). The test ran the rollback:

```text
$ bin/ship rollback
rolled back v4 -> v3 (0.2 ms)
```

After restarting the process, the app was back to the last good code and the same config, and the broken route worked again:

```text
$ curl -s 'localhost:18080/price?amount=100'
{"amount":100,"with_tax":110}
```

The number of `build` lines in the log was still four. **The rollback did not build anything.** It did not run Composer, did not talk to Git and did not need the network. It only moved the `current` pointer to a release that already existed, was already tested and was already checked by `verify`. And `v4` was not deleted: it stays in the list, so someone can look at what went wrong.

```text
$ bin/ship list
v1    commit=cb994cc config=bfa9c701
v2    commit=cb994cc config=97d26be6
v3 *  commit=4e7f292 config=97d26be6
v4    commit=743cad6 config=97d26be6
```

The `*` marks the current release.

![Diagram: four boxes in a row, the releases v1, v2, v3 and v4. Before the rollback, a current pointer sits on v4, marked as bad code. After the rollback, the pointer sits on v3, marked as last good. A note says rollback does not build anything, it points current at an older release](/images/posts/twelve-factor-build-release-run/rollback-en.svg)

## The run stage should not need the internet

The factor says the run stage must have few moving parts, because it can happen at night after a reboot. The test checked that. It pointed the package registry to a proxy that nobody listens on, as if the registry were down, and started the app from the release:

```text
$ bin/ship activate v3
$ curl -s localhost:18080/health
{"status":"ok"}
start from release: 137 ms
```

The app started in 137 ms with the registry down, because everything it needs was already inside the release.

For comparison, the test also ran the mixed way: a `git clone` into the live folder, with `composer install` on the server. With a warm cache, the install took 447 ms. Then the test removed `vendor/` and simulated a restart on a clean machine with the registry down:

```text
$ composer install --no-dev ...
composer exit code: 100
 - curl error 7 while downloading https://repo.packagist.org/packages.json: Failed to connect to 127.0.0.1 port 9 ...
$ ls legacy/vendor
ls: cannot access 'legacy/vendor': No such file or directory
```

In the mixed way, the app does not come back, and the failure happens exactly when nobody is looking.

## The hand edit in the live folder

The last test of the mixed way is the quick fix. Someone edited `src/Pricing.php` directly in the live folder. At the next deploy, `git pull` refused to run:

```text
$ cd legacy && git status --short
 M src/Pricing.php
$ cd legacy && git pull --ff-only
error: Your local changes to the following files would be overwritten by merge:
	src/Pricing.php
Please commit your changes or stash them before you merge.
Aborting
```

Git protected the fix this time. But if someone had run `git checkout .` to get past the error, the fix would disappear with no trace. In either case, what runs in production was not in any commit. With releases, a fix is a new commit, a new build and a new release, and it goes through the same line as everything else.

## Where this lives in real tools

The lab is small, but the idea is old and widely used:

- [Capistrano](https://capistranorb.com/) (a deploy tool that runs commands on servers) is the example in the original text. It keeps each release in a `releases` folder, makes `current` a link to one of them and has a `rollback` command. The lab copied that shape.
- A [Docker](https://www.docker.com/) image is a build: the code and its dependencies, frozen. The image plus the environment variables you pass when the container starts is a release. Starting the container is the run. [Kubernetes](https://kubernetes.io/) (a system that runs containers on many machines) keeps a history of revisions and can roll back a deployment to a previous one.
- [Heroku](https://www.heroku.com/), the platform behind the original text, builds the app when you push, combines the result with the config variables into a numbered release, and lets you go back to an older one.
- With [Hyperf](https://hyperf.wiki/) (a PHP framework for long-running services), the shape is the same: `composer install --no-dev --classmap-authoritative` in the build, and `php bin/hyperf.php start` in the run. One detail matters: a Hyperf process loads the code into memory once. Pointing `current` at another release is not enough, the process must be restarted to see it. The lab had the same behavior, and every test restarted the app after switching.

## Cautions

- **Rollback does not undo the database.** If release `v4` ran a migration that changed a table, going back to `v3` brings back the old code, not the old table. That is why migrations should be written so that the old and the new code both work for a while. The lab had no database, so this was not tested.
- **The lab is one machine.** Real deployments have many servers, and the switch needs a plan (one by one, or behind a load balancer). The lab did not test that.
- **Files users upload do not belong in the release.** A release is replaced on every deploy, so anything the app writes while running needs to live in a backing service (factor IV), such as object storage.
- **Keep a limited number of releases.** Old releases use disk. Keeping the last few is usually enough, and the ledger can still list the rest.

## How to tell if your project follows factor V

A few quick questions:

- Is there a step that builds the app, separate from the step that runs it, and does it run somewhere other than the production server?
- Does the run stage need to download anything, or can it start with no network?
- Does every deploy have an ID that tells which code and which config it used?
- If the config changes, do you create a new release instead of editing a file on the server?
- Can you go back to the previous version without building again? How long would it take at 3 a.m.?
- Is it impossible, or at least detectable, for someone to change the code in the live folder?

If a few answers are "no", that is normal. A good first step is small: stop running `composer install` on the server, and keep the last two or three deploys in separate folders with a `current` link.

## Next article

The next article in the series covers factor VI, **processes**: why the app should run as one or more stateless processes, and where the data should live instead.

## Glossary

- **Build:** the step that turns code into something ready to run, with the dependencies installed and the assets prepared.
- **Release:** a build plus the config of one deploy, with a unique ID. It never changes after creation.
- **Run:** starting the app's processes from a release.
- **Rollback:** going back to a previous release.
- **Immutable:** cannot be changed after it is created. A change becomes a new thing.
- **Ledger:** a list where you only add new entries and never edit old ones.
- **Symlink:** a name that points to another folder or file, like a shortcut. Changing where it points is a very fast operation.
- **Atomic:** happens all at once or not at all, with no half-done state in between.
- **Hash:** a short fingerprint of a file's content. If one character changes, the hash changes.
- **Manifest:** the list of fingerprints of everything inside a release. It is used to check that nothing changed.
- **Health check:** a request that tells whether the app is working. It is useful only if it exercises something real.

## Sources

- [The Twelve-Factor App: V. Build, release, run](https://12factor.net/build-release-run)
- [The Twelve-Factor App: II. Dependencies](https://12factor.net/dependencies)
- [Composer: install command](https://getcomposer.org/doc/03-cli.md#install-i)
- [Composer: the lock file](https://getcomposer.org/doc/01-basic-usage.md#installing-with-composer-lock)
- [PHP: built-in web server](https://www.php.net/manual/en/features.commandline.webserver.php)
- [Capistrano: structure of the deploy folder](https://capistranorb.com/documentation/getting-started/structure/)
- [Docker: what is an image](https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-an-image/)
- [Kubernetes: rolling back a Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-back-a-deployment)
- [Heroku: releases](https://devcenter.heroku.com/articles/releases)
- [Hyperf: documentation](https://hyperf.wiki/)
