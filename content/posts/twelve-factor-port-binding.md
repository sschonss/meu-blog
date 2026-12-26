---
title: '12 factors: the app listens on its own port'
date: 2027-01-11
description: 'Factor VII of the Twelve factors in practice series: why an app should listen for requests by itself, on a port, instead of depending on a web server configured outside it, shown with a Swoole HTTP server in plain PHP.'
translationKey: twelve-factor-port-binding
series: ['Twelve factors in practice']
series_weight: 7
tags: ['Architecture', 'PHP']
---

A team wants to run a second copy of an app on the same server, to test a new version next to the old one. The code is the same, so it should be simple: start it again. But the second copy refuses to start. The port is already in use. And the port is not written anywhere in the app. It is written in a configuration file that lives outside the code, next to the folder where the app is installed. To run the second copy, someone has to copy that file and change the port, the folder and a few other paths.

This is a small problem, but it shows a bigger one: the app does not fully control how it is reached. Part of what makes it "a service on the network" lives outside it.

This is the seventh article in the **Twelve factors in practice** series. The [first one](/posts/twelve-factor-codebase/) covered factor I, codebase. The [second one](/posts/twelve-factor-dependencies/) covered factor II, dependencies. The [third one](/posts/twelve-factor-config/) covered factor III, config. The [fourth one](/posts/twelve-factor-backing-services/) covered factor IV, backing services. The [fifth one](/posts/twelve-factor-build-release-run/) covered factor V, build, release, run. The [sixth one](/posts/twelve-factor-processes/) covered factor VI, processes, and showed why the app should keep nothing inside its processes. Now it is time for factor VII, **port binding**: why the app should listen for requests by itself, on a port, instead of depending on a web server configured outside it.

## Before we start: six words

- **Port:** a numbered door on a machine. A program that wants to receive network requests picks a port and waits there. For example, web traffic usually arrives at port 80 or 443.
- **Bind:** to take a port for yourself. When a program binds to port 8080, it becomes the one that receives what arrives at that door.
- **Web server:** a program that receives HTTP requests and decides what to do with them, such as [nginx](https://nginx.org/) (a popular web server).
- **Swoole:** an extension for [PHP](https://www.php.net/) that lets PHP run as a long-lived server. With [Swoole](https://www.swoole.com/), the PHP process itself listens on a port and answers HTTP requests, without another web server in front of it.
- **Worker:** a process that does the work. A Swoole server has one master process, which listens on the port, and several worker processes, which run the app code.
- **Self-contained:** carries everything it needs to do its job. Here, an app that can receive HTTP requests without another program being configured for it.

## What factor VII says

The original text starts by describing how web apps were often deployed: inside a web server container. A Java app could run inside [Apache Tomcat](https://tomcat.apache.org/), for example. For a long time, the common PHP setup followed the same idea: a web server such as nginx received the HTTP request and passed it to php-fpm, a set of PHP processes that run the code for the web server.

The factor says a twelve-factor app is **completely self-contained**. It does not rely on a web server being injected into the execution environment to create a web-facing service. Instead, **the web app exports HTTP as a service by binding to a port**, and listens to requests that arrive on that port.

The original text adds two notes:

- In local development, the developer visits the app at a URL like `http://localhost:5000/`. In production, a routing layer sends requests from a public address to the port-bound processes.
- This is usually done by declaring the server library as a dependency ([factor II](/posts/twelve-factor-dependencies/)). The server code is part of the app, not of the environment.

And one consequence: **port binding also means that one app can become a backing service for another app**, by giving its URL as a resource handle in the config of the app that uses it. This connects to [factor IV](/posts/twelve-factor-backing-services/).

An analogy helps. Think of a shop. In the injected model, the shop is a room inside a shopping mall. The mall decides which door the shop uses, where the signs point, and what happens if the shop moves to another floor. In the port binding model, the shop has its own street door, with its own number. It can move to another street and keep working, because the door goes with it.

## The old model: a web server in front of php-fpm

For many years, the usual way to put a PHP app online was nginx (or Apache) plus php-fpm. php-fpm, the PHP FastCGI Process Manager, is a set of PHP processes that wait for work from a web server. It works well, and it still runs a huge number of sites. But in this setup, the app does not listen to HTTP. The web server does.

The nginx configuration decides which port receives the requests, which folder contains the app, and which PHP file runs. The app code knows none of this. If the port changes, or the folder moves, the change happens outside the app.

![Diagram: a client sends an HTTP request to nginx, which owns the port and the folder. nginx passes the request over FastCGI to php-fpm, which runs the PHP code. The app code does not know the port. Below, a box with the nginx config and the php-fpm pool, holding ports, folder and script, points to nginx and php-fpm](/images/posts/twelve-factor-port-binding/injected-en.svg)

This is not a criticism of nginx or php-fpm. The point of the factor is about **where the knowledge lives**: inside the app, or in the environment around it.

Today, many PHP services use a different model. With Swoole, the PHP process stays alive and listens on a port by itself. [Hyperf](https://hyperf.wiki/), a PHP framework built on Swoole, starts its HTTP server this way. Other app servers, such as [FrankenPHP](https://frankenphp.dev/) and [RoadRunner](https://roadrunner.dev/), also let the app listen on its own port. The lab for this article uses Swoole.

## The lab: the same app, two models

The lab has one small app in plain PHP. No framework. It has three routes:

- `/` says who answered: the runtime, the process ID and the port;
- `/price` returns a price with tax;
- `/checkout` asks another app, the price service, for the price, and adds shipping.

The same routes ran in two models:

1. **The old model:** nginx 1.26 received HTTP, and php-fpm 8.4 ran the code. This is only the "before" contrast.
2. **The Swoole model:** a Swoole 6.3 HTTP server (`Swoole\Http\Server`) in plain PHP, which reads the `PORT` environment variable and binds to that port. Swoole ran from the official [phpswoole/swoole](https://hub.docker.com/r/phpswoole/swoole) Docker image.

Everything ran on one machine, on the loopback address.

## The old model in the lab

The first test started nginx and php-fpm:

```text
GET http://127.0.0.1:18780/                    {"app":"shop","runtime":"php-fpm behind nginx","pid":140403,"port":18780}  [HTTP 200]
```

It works. But the port is in the nginx config, together with the folder and the script:

```text
listen 127.0.0.1:18780;
root /workspace/labs/twelve-factor-port-binding/app;
fastcgi_param SCRIPT_FILENAME $document_root/index.php;
fastcgi_pass 127.0.0.1:18790;
```

The test then tried to start a second copy with the same configuration, like the team in the opening of the article:

```text
-- start a second copy with the same config (same HTTP port 18780):
nginx: [emerg] bind() to 127.0.0.1:18780 failed (98: Address already in use)
-- a second copy needs a second nginx config and a second php-fpm pool, with new ports:
started php-fpm pool b on 127.0.0.1:18791 (pid 140433)
started nginx b on 127.0.0.1:18781 -> php-fpm 127.0.0.1:18791
```

The second copy needed two new config files outside the app. And when the app folder moved, nginx kept pointing to the old folder, and the answer became an error:

```text
-- the app folder moves:
GET http://127.0.0.1:18780/                      [HTTP 500]
```

## Swoole: the app binds its own port

The Swoole version is short. It reads the port from the environment, creates the HTTP server on that port, and answers the routes:

```php
<?php
use Swoole\Http\Server;

// The port comes from the PORT environment variable.
$port = getenv('PORT');
if ($port === false || $port === '') {
    fwrite(STDERR, "PORT is not set\n");
    exit(1);
}

$server = new Server('127.0.0.1', (int) $port);
$server->set(['worker_num' => (int) (getenv('WORKERS') ?: 2)]);

$server->on('request', function ($request, $response) use ($port) {
    // the routes of the app
});

$server->start();
```

The port is config, and it comes from the environment, as [factor III](/posts/twelve-factor-config/) asks. The test started two copies from the same code, changing only `PORT`:

```text
started Swoole app a with PORT=18701 (container tf7-swoole-a)
GET http://127.0.0.1:18701/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":13,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18701/price?amount=200    {"amount":200,"with_tax":220,"served_by_pid":12}  [HTTP 200]
-- a second copy from the same code, only PORT changes:
started Swoole app b with PORT=18702 (container tf7-swoole-b)
GET http://127.0.0.1:18702/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":13,"port":18702}  [HTTP 200]
-- environment of each copy:
copy a: PORT=18701 APP_NAME=shop 
copy b: APP_NAME=shop PORT=18702 
```

Two copies, two ports, **no config file outside the app**. The only difference is one environment variable.

The app also refuses to start when the port is missing, invalid, or already taken, instead of guessing:

```text
-- PORT missing or invalid: the app refuses to start
Swoole app c did not start:
PORT is not set
exit code 1
Swoole app d did not start:
PORT is not a valid port: abc
exit code 1
-- PORT already taken by another copy:
Swoole app e did not start:
failed to listen server port[127.0.0.1:18701], Error: Address already in use[98]
exit code 1
```

And when the folder moved, nothing had to be edited:

```text
moved app/ to app-v2/, started with PORT=18703, no config edited
GET http://127.0.0.1:18703/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":12,"port":18703}  [HTTP 200]
```

![Diagram: a client sends HTTP requests to two copies of the same Swoole app. Copy a listens on PORT 18701 and copy b listens on PORT 18702. A box on the right says same code, same start command, only PORT changes](/images/posts/twelve-factor-port-binding/self-contained-en.svg)

## A proxy in front

Port binding does not mean that every app is exposed directly to the internet. In production, a routing layer usually sits in front, as the original text says. The difference is that this layer only forwards HTTP to a port. It does not need to know where the code is or which script to run.

The test put a tiny proxy, written in plain PHP, in front of the two Swoole copies. It sends each request to the next copy, in round robin:

```text
started proxy on 127.0.0.1:18700 -> 127.0.0.1:18701,127.0.0.1:18702
GET http://127.0.0.1:18700/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":13,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18700/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":12,"port":18702}  [HTTP 200]
GET http://127.0.0.1:18700/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":12,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18700/                    {"app":"shop","runtime":"swoole 6.3.3","worker_pid":13,"port":18702}  [HTTP 200]
...
-- requests per copy, 20 requests through the proxy:
     10 "port":18701
     10 "port":18702
```

Of 20 requests, 10 went to the copy on port 18701 and 10 to the copy on port 18702. The client only knows port 18700.

## One Swoole app as a backing service for another

The next test used the `/checkout` route. The checkout app needs a price, and it asks the price service over HTTP. Both are Swoole apps. The address of the price service comes from `PRICE_SERVICE_URL`:

```text
started Swoole app price with PORT=18705 (container tf7-swoole-price)
started Swoole app checkout with PORT=18706 (container tf7-swoole-checkout)
GET http://127.0.0.1:18706/checkout?amount=200 {"price_service":"http://127.0.0.1:18705","with_tax":220,"shipping":15,"total":235}  [HTTP 200]
-- the price service moves to another port; only the URL changes
GET http://127.0.0.1:18706/checkout?amount=200 {"error":"price service unavailable","price_service":"http://127.0.0.1:18705"}  [HTTP 502]
GET http://127.0.0.1:18706/checkout?amount=200 {"price_service":"http://127.0.0.1:18707","with_tax":220,"shipping":15,"total":235}  [HTTP 200]
```

The price service moved from port 18705 to port 18707. While the checkout app still had the old URL, it answered 502. After changing only `PRICE_SERVICE_URL`, it worked again. The price service is a backing service, attached by a URL, exactly like the databases in factor IV.

![Diagram: a client sends a request to the checkout app, a Swoole app on PORT 18706. The checkout app calls the price service, another Swoole app on PORT 18705, over HTTP, using the URL in PRICE_SERVICE_URL](/images/posts/twelve-factor-port-binding/backing-service-en.svg)

## Inside a Swoole app: one master, several workers

A Swoole server is not a single process. It starts a master process, which listens on the port, and a number of worker processes, which run the app code. The test looked at the processes inside the container:

```text
PID                 PPID                CMD
204505              204493              php /lab/swoole.php
204514              204505              php /lab/swoole.php
204515              204505              php /lab/swoole.php
-- which worker answered 10 requests:
      2 "worker_pid":12
      8 "worker_pid":13
```

With `WORKERS=2`, there is one master and two workers, and both workers answered requests. With `WORKERS=4`:

```text
-- with WORKERS=4:
PID                 PPID                CMD
204701              204687              php /lab/swoole.php
204710              204701              php /lab/swoole.php
204711              204701              php /lab/swoole.php
204712              204701              php /lab/swoole.php
204713              204701              php /lab/swoole.php
      2 "worker_pid":14
     18 "worker_pid":16
```

One master and four workers. All of them share the same port. This is the link with the next factor: one app listening on one port can still run several processes inside.

![Diagram: a client sends HTTP requests to the master process of a Swoole app, which listens on PORT 18701. The master passes the requests to worker 1, worker 2 and worker 3, which answer them](/images/posts/twelve-factor-port-binding/process-model-en.svg)

## Summary of the lab

| Question | Old model: nginx + php-fpm | Swoole app |
| --- | --- | --- |
| Who listens to HTTP? | nginx | the app itself |
| Where is the port written? | in the nginx config, outside the app | in the `PORT` environment variable |
| Second copy on the same machine | new nginx config and new php-fpm pool | same command, another `PORT` |
| Config files outside the app, per copy | 2 | 0 |
| App folder moves | HTTP 500, fix outside the app | nothing to edit, HTTP 200 |
| Behind a proxy | n/a | 20 requests split 10 and 10 between two copies |

## Where this lives in real tools

- [Swoole](https://www.swoole.com/) gives PHP an HTTP server that runs inside the PHP process and binds to a port.
- [Hyperf](https://hyperf.wiki/) is built on Swoole. It starts with `php bin/hyperf.php start`, and the port of its HTTP server is set in its server config, which can read the environment.
- [FrankenPHP](https://frankenphp.dev/) and [RoadRunner](https://roadrunner.dev/) are app servers for PHP that also follow the idea of the app listening on its own port.
- Containers follow the same idea. A [Docker](https://www.docker.com/) image declares the port the app listens on, and the platform maps it. In [Kubernetes](https://kubernetes.io/) (a system that runs containers on many machines), a container lists its ports, and a Service sends traffic to them.

## Cautions

- **Self-contained does not mean exposed.** A production app usually sits behind a routing layer or a load balancer that handles TLS (the encryption of HTTPS), public addresses and routing. The factor is about the app being able to listen by itself, not about removing everything in front of it.
- **A long-lived server keeps memory between requests.** This is useful for speed, but it means state can stay in memory by accident, as [factor VI](/posts/twelve-factor-processes/) explained.
- **nginx in front of php-fpm is not wrong by itself.** Many production systems use it well. The cost appears when the web server config becomes part of how the app is deployed, copied and moved.
- **The lab is small.** It ran on one machine, with one app and a simple proxy. It did not test TLS, public routing or many machines.

## How to tell if your project follows factor VII

A few quick questions:

- Can the app start and answer HTTP requests with a single command, without a web server configured outside it?
- Where is the port written? In the app's environment, or in a server config file?
- To run a second copy on the same machine, do you only change a port, or do you copy and edit server config files?
- If the app folder moves, does anything outside the app need to change?
- When one app calls another, does it use a URL from its config?

If some answers are "no", that is common in PHP projects with a long history. A good first step is to make the app runnable with one command and one `PORT` variable, even if production still uses nginx in front.

## Next article

The next article in the series covers factor VIII, **concurrency**: how the app scales out by running more processes, and how different kinds of work can run in different process types.

## Glossary

- **Port:** a numbered door on a machine where a program waits for network requests.
- **Bind:** to take a port, so the program receives what arrives there.
- **Port binding:** the app itself listens on a port and exports HTTP as a service.
- **Web server:** a program that receives HTTP requests, such as nginx.
- **php-fpm:** a set of PHP processes that run code for a web server.
- **Swoole:** a PHP extension that lets PHP run as a long-lived server that listens on a port.
- **Master process:** in Swoole, the process that listens on the port and manages the workers.
- **Worker:** a process that runs the app code and answers requests.
- **Self-contained:** carries everything needed to do its job.
- **Routing layer:** a component in front of the app that sends public requests to the right port.
- **Environment variable:** a value given to a process when it starts, such as `PORT`.
- **Backing service:** a service the app uses over the network, such as a database or another app.

## Sources

- [The Twelve-Factor App: VII. Port binding](https://12factor.net/port-binding)
- [The Twelve-Factor App: III. Config](https://12factor.net/config)
- [The Twelve-Factor App: IV. Backing services](https://12factor.net/backing-services)
- [Swoole: documentation](https://wiki.swoole.com/)
- [Swoole: official Docker image](https://hub.docker.com/r/phpswoole/swoole)
- [Hyperf: documentation](https://hyperf.wiki/)
- [nginx](https://nginx.org/)
- [PHP: FastCGI Process Manager (FPM)](https://www.php.net/manual/en/install.fpm.php)
- [FrankenPHP: documentation](https://frankenphp.dev/docs/)
- [RoadRunner: documentation](https://docs.roadrunner.dev/)
- [Apache Tomcat](https://tomcat.apache.org/)
- [Docker: container networking](https://docs.docker.com/engine/network/)
- [Kubernetes: Service](https://kubernetes.io/docs/concepts/services-networking/service/)
