---
title: '12 factors: an app that opens its own door'
date: 2027-01-11
description: 'Factor VII of the Twelve factors in practice series: why an app should listen for requests by itself, on a port, instead of depending on a web server configured outside it, shown with nginx, php-fpm and plain PHP.'
translationKey: twelve-factor-port-binding
series: ['Twelve factors in practice']
series_weight: 7
tags: ['Architecture', 'PHP']
---

A team wants to run a second copy of an app on the same server, to test a new version next to the old one. The code is the same, so it should be simple: start it again. But the second copy refuses to start. The port is already in use. And the port is not written anywhere in the app. It is written in a web server configuration file that lives outside the code, next to the folder where the app is installed. To run the second copy, someone has to copy that file, change the port, change the folder, and change the address where the PHP processes listen.

This is a small problem, but it shows a bigger one: the app does not fully control how it is reached. Part of what makes it "a service on the network" lives outside it.

This is the seventh article in the **Twelve factors in practice** series. The [first one](/posts/twelve-factor-codebase/) covered factor I, codebase. The [second one](/posts/twelve-factor-dependencies/) covered factor II, dependencies. The [third one](/posts/twelve-factor-config/) covered factor III, config. The [fourth one](/posts/twelve-factor-backing-services/) covered factor IV, backing services. The [fifth one](/posts/twelve-factor-build-release-run/) covered factor V, build, release, run. The [sixth one](/posts/twelve-factor-processes/) covered factor VI, processes, and showed why the app should keep nothing inside its processes. Now it is time for factor VII, **port binding**: why the app should listen for requests by itself, on a port, instead of depending on a web server configured outside it.

## Before we start: six words

- **Port:** a numbered door on a machine. A program that wants to receive network requests picks a port and waits there. For example, web traffic usually arrives at port 80 or 443.
- **Bind:** to take a port for yourself. When a program binds to port 8080, it becomes the one that receives what arrives at that door.
- **Web server:** a program that receives HTTP requests and decides what to do with them, such as [nginx](https://nginx.org/) (a popular web server).
- **php-fpm:** the PHP FastCGI Process Manager, a set of PHP processes that wait for work from a web server. It is part of [PHP](https://www.php.net/).
- **FastCGI:** the protocol a web server uses to pass a request to php-fpm. It is not HTTP. php-fpm does not talk HTTP with the outside world.
- **Self-contained:** carries everything it needs to do its job. Here, an app that can receive HTTP requests without another program being configured for it.

## What factor VII says

The original text starts by describing how web apps were often deployed: inside a web server container. A Java app could run inside [Apache Tomcat](https://tomcat.apache.org/), for example. In PHP, the common setup is similar in spirit: nginx receives the HTTP request and passes it to php-fpm, which runs the code.

The factor says a twelve-factor app is **completely self-contained**. It does not rely on a web server being injected into the execution environment to create a web-facing service. Instead, **the web app exports HTTP as a service by binding to a port**, and listens to requests that arrive on that port.

The original text adds two notes:

- In local development, the developer visits the app at a URL like `http://localhost:5000/`. In production, a routing layer sends requests from a public address to the port-bound processes.
- This is usually done by declaring the server library as a dependency ([factor II](/posts/twelve-factor-dependencies/)). The server code is part of the app, not of the environment.

And one consequence: **port binding also means that one app can become a backing service for another app**, by giving its URL as a resource handle in the config of the app that uses it. This connects to [factor IV](/posts/twelve-factor-backing-services/).

An analogy helps. Think of a shop. In the injected model, the shop is a room inside a shopping mall. The mall decides which door the shop uses, where the signs point, and what happens if the shop moves to another floor. In the port binding model, the shop has its own street door, with its own number. It can move to another street and keep working, because the door goes with it.

![Diagram: a client sends an HTTP request to nginx, which owns the port and the folder. nginx passes the request over FastCGI to php-fpm, which runs the PHP code. The app code does not know the port. Below, a box with the nginx config and the php-fpm pool, holding ports, folder and script, points to nginx and php-fpm](/images/posts/twelve-factor-port-binding/injected-en.svg)

## The common PHP setup

For many years, the usual way to put a PHP app online was nginx (or Apache) plus php-fpm. It works well, and it runs a huge number of sites. But in this setup, the app does not listen to HTTP. The web server does.

The nginx configuration decides:

- which port receives the requests;
- which folder contains the app;
- which PHP file runs for each request;
- where php-fpm is listening.

The app code knows none of this. If the port changes, or the folder moves, the change happens outside the app.

This is not a criticism of nginx or php-fpm. They are solid tools. The point of the factor is about **where the knowledge lives**: inside the app, or in the environment around it.

## The lab: the same app, two ways

The lab has one small app in plain PHP. No framework. It has three routes:

- `/` says who answered: the runtime, the process ID and the port;
- `/price` returns a price with tax;
- `/checkout` asks another app, the price service, for the price, and adds shipping.

The same code ran in two ways:

1. **Behind nginx and php-fpm.** nginx 1.26 received HTTP, and php-fpm 8.4 ran the code.
2. **Self-contained.** A small start script reads the `PORT` environment variable and starts the [PHP built-in web server](https://www.php.net/manual/en/features.commandline.webserver.php) (a small web server that comes with PHP) on that port. The built-in server is for development, but it shows the idea. In production, the same idea appears in tools like [FrankenPHP](https://frankenphp.dev/) (a PHP app server), [RoadRunner](https://roadrunner.dev/) (an app server for PHP) and [Hyperf](https://hyperf.wiki/) (a PHP framework whose HTTP server binds its own port).

Everything ran on one machine, on the loopback address.

## Behind nginx and php-fpm

The first test started php-fpm and nginx, and sent requests through nginx:

```text
GET http://127.0.0.1:18780/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126203,"port":18780}  [HTTP 200]
GET http://127.0.0.1:18780/price?amount=200  {"amount":200,"with_tax":220,"served_by_pid":126202}  [HTTP 200]
```

It works. But look at where the port comes from. It is in the nginx config, together with the folder and the script:

```text
listen 127.0.0.1:18780;
root /workspace/labs/twelve-factor-port-binding/app;
fastcgi_param SCRIPT_FILENAME $document_root/index.php;
fastcgi_pass 127.0.0.1:18790;
```

The app itself does not speak HTTP. The test sent an HTTP request straight to php-fpm:

```text
curl exit code 56 (56 = connection reset by peer)
```

php-fpm closed the connection. It only understands FastCGI, the protocol nginx uses to talk to it.

### A second copy

Then the test tried to start a second copy with the same configuration, like the team in the opening of the article:

```text
-- start a second nginx with the same config (same HTTP port 18780):
nginx: [emerg] bind() to 127.0.0.1:18780 failed (98: Address already in use)
-- start a second php-fpm pool with the same config (same FastCGI port 18790):
ERROR: unable to bind listening socket for address '127.0.0.1:18790': Address already in use (98)
ERROR: FPM initialization failed
```

Both refused. To run the second copy, the test had to write a second nginx config and a second php-fpm pool, with new ports:

```text
started php-fpm pool b on 127.0.0.1:18791 (pid 126505)
started nginx b on 127.0.0.1:18781 -> php-fpm 127.0.0.1:18791
GET http://127.0.0.1:18780/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126202,"port":18780}  [HTTP 200]
GET http://127.0.0.1:18781/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126516,"port":18781}  [HTTP 200]
```

The two copies answered on ports 18780 and 18781. The difference between their configs is only the ports and the log and pid file names:

```text
14c14
<     listen 127.0.0.1:18780;
---
>     listen 127.0.0.1:18781;
19c19
<       fastcgi_pass 127.0.0.1:18790;
---
>       fastcgi_pass 127.0.0.1:18791;
```

It works, but each copy needs its own set of files outside the app. With ten copies, there are ten sets to keep correct.

### The folder moves

The next test moved the app folder to another name, without changing anything else:

```text
-- right after the move, php-fpm still answers from its opcode cache (opcache.revalidate_freq=2):
GET http://127.0.0.1:18780/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126203,"port":18780}  [HTTP 200]
-- 3 seconds later:
GET http://127.0.0.1:18780/                    [HTTP 500]
```

For a couple of seconds, php-fpm still answered, because it keeps compiled code in memory and only checks the file again every 2 seconds. Then the answer became an error: nginx was still pointing to the old folder. The fix was to edit the `root` in the nginx config and reload nginx:

```text
root /workspace/labs/twelve-factor-port-binding/app-v2;
GET http://127.0.0.1:18780/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126203,"port":18780}  [HTTP 200]
```

Again, the fix was outside the app.

## Self-contained: the app binds its own port

Then the test ran the same code as a self-contained app. The start script is short:

```php
<?php
// The port comes from the PORT environment variable.
$port = getenv('PORT');
if ($port === false || $port === '') {
    fwrite(STDERR, "PORT is not set\n");
    exit(1);
}
pcntl_exec(PHP_BINARY, ['-S', "127.0.0.1:$port", '-t', __DIR__, __DIR__ . '/index.php']);
```

The port is config, and it comes from the environment, as [factor III](/posts/twelve-factor-config/) asks. The test started two copies from the same code, changing only `PORT`:

```text
started self-contained app a with PORT=18701 (pid 126589)
GET http://127.0.0.1:18701/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126589,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18701/price?amount=200  {"amount":200,"with_tax":220,"served_by_pid":126589}  [HTTP 200]
-- a second copy from the same code, only PORT changes:
started self-contained app b with PORT=18702 (pid 126602)
GET http://127.0.0.1:18702/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126602,"port":18702}  [HTTP 200]
-- no config file outside the app. Environment of each process:
copy a: PORT=18701 APP_NAME=shop 
copy b: PORT=18702 APP_NAME=shop 
```

Two copies, two ports, **no config file outside the app**. The only difference is one environment variable.

The app also refuses to start when the port is missing or invalid, instead of guessing:

```text
PORT is not set
exit code 1
PORT is not a valid port: abc
exit code 1
```

And when the folder moved, nothing had to be edited:

```text
moved app/ to app-v2/, started with PORT=18703, no config edited
GET http://127.0.0.1:18703/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126643,"port":18703}  [HTTP 200]
```

![Diagram: a client sends HTTP requests to two copies of the same app. Copy a listens on PORT 18701 and copy b listens on PORT 18702. A box on the right says same code, same start command, only PORT changes](/images/posts/twelve-factor-port-binding/self-contained-en.svg)

## A proxy in front

Port binding does not mean that every app is exposed directly to the internet. In production, a routing layer usually sits in front, as the original text says. The difference is that this layer only forwards HTTP to a port. It does not need to know where the code is or which script to run.

The test put a tiny proxy, written in plain PHP, in front of the two self-contained copies. It sends each request to the next copy, in round robin:

```text
started proxy on 127.0.0.1:18700 -> 127.0.0.1:18701,127.0.0.1:18702
GET http://127.0.0.1:18700/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126655,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18700/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126672,"port":18702}  [HTTP 200]
GET http://127.0.0.1:18700/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126655,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18700/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126672,"port":18702}  [HTTP 200]
```

The answers alternate between the copy on port 18701 and the copy on port 18702. The client only knows port 18700.

## One app as a backing service for another

The last test used the `/checkout` route. The checkout app needs a price, and it asks the price service over HTTP. The address of the price service comes from `PRICE_SERVICE_URL`:

```text
started self-contained app price with PORT=18705 (pid 126699)
started self-contained app checkout with PORT=18706 (pid 126708)
GET http://127.0.0.1:18706/checkout?amount=200 {"price_service":"http://127.0.0.1:18705","with_tax":220,"shipping":15,"total":235}  [HTTP 200]
-- the price service moves to another port; only the URL changes
GET http://127.0.0.1:18706/checkout?amount=200 {"error":"price service unavailable","price_service":"http://127.0.0.1:18705"}  [HTTP 502]
GET http://127.0.0.1:18706/checkout?amount=200 {"price_service":"http://127.0.0.1:18707","with_tax":220,"shipping":15,"total":235}  [HTTP 200]
```

The price service moved from port 18705 to port 18707. While the checkout app still had the old URL, it answered 502. After changing only `PRICE_SERVICE_URL`, it worked again. The price service is a backing service, attached by a URL, exactly like the databases in factor IV.

![Diagram: a client sends a request to the checkout app on PORT 18706. The checkout app calls the price service on PORT 18705 over HTTP, using the URL in PRICE_SERVICE_URL](/images/posts/twelve-factor-port-binding/backing-service-en.svg)

## Summary of the lab

| Question | nginx + php-fpm | Self-contained |
| --- | --- | --- |
| Who listens to HTTP? | nginx | the app |
| Where is the port written? | in the nginx config, outside the app | in the `PORT` environment variable |
| Second copy on the same machine | new nginx config and new php-fpm pool | same command, another `PORT` |
| Config files outside the app, per copy | 2 | 0 |
| App folder moves | edit `root` in nginx and reload (after about 2 seconds, HTTP 500) | nothing to edit, HTTP 200 |

The test also measured the time from the start command until the first HTTP 200, five times each. nginx plus php-fpm took about 134 ms, and the self-contained app about 119 ms. Both start fast. The difference between the two models is not speed, it is where the configuration lives.

## Where this lives in real tools

- The [PHP built-in web server](https://www.php.net/manual/en/features.commandline.webserver.php) binds to a host and port given on the command line. It is meant for local development.
- [FrankenPHP](https://frankenphp.dev/) and [RoadRunner](https://roadrunner.dev/) are app servers for PHP. The app runs together with its server, and the server listens on a port.
- [Hyperf](https://hyperf.wiki/) starts its own HTTP server with `php bin/hyperf.php start`, and the port is set in its server config, which can read the environment.
- Containers follow the same idea. A [Docker](https://www.docker.com/) image declares the port the app listens on, and the platform maps it. In [Kubernetes](https://kubernetes.io/) (a system that runs containers on many machines), a container lists its ports, and a Service sends traffic to them.

## Cautions

- **Self-contained does not mean exposed.** A production app usually sits behind a routing layer or a load balancer that handles TLS (the encryption of HTTPS), public addresses and routing. The factor is about the app being able to listen by itself, not about removing everything in front of it.
- **The built-in server is for development.** It handles one request at a time per process and is not designed for production traffic. For production, use a server made for it.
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
- **php-fpm:** a set of PHP processes that run code for a web server, using FastCGI.
- **FastCGI:** the protocol between a web server and php-fpm. It is not HTTP.
- **Self-contained:** carries everything needed to do its job.
- **Routing layer:** a component in front of the app that sends public requests to the right port.
- **Environment variable:** a value given to a process when it starts, such as `PORT`.
- **Opcode cache:** a memory cache of compiled PHP code. It can keep answering for a short time after a file changes or disappears.
- **Backing service:** a service the app uses over the network, such as a database or another app.

## Sources

- [The Twelve-Factor App: VII. Port binding](https://12factor.net/port-binding)
- [The Twelve-Factor App: III. Config](https://12factor.net/config)
- [The Twelve-Factor App: IV. Backing services](https://12factor.net/backing-services)
- [nginx](https://nginx.org/)
- [PHP: FastCGI Process Manager (FPM)](https://www.php.net/manual/en/install.fpm.php)
- [PHP: built-in web server](https://www.php.net/manual/en/features.commandline.webserver.php)
- [PHP: OPcache configuration](https://www.php.net/manual/en/opcache.configuration.php)
- [FrankenPHP: documentation](https://frankenphp.dev/docs/)
- [RoadRunner: documentation](https://docs.roadrunner.dev/)
- [Hyperf: documentation](https://hyperf.wiki/)
- [Apache Tomcat](https://tomcat.apache.org/)
- [Docker: container networking](https://docs.docker.com/engine/network/)
- [Kubernetes: Service](https://kubernetes.io/docs/concepts/services-networking/service/)
