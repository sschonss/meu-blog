---
title: 'Tracking production exceptions in Laravel without installing an SDK'
date: 2026-12-14
description: 'What Laravel Cloud already gives you for exceptions with no package to install, what a lab showed about it, and when Nightwatch or an SDK like Sentry still earns its place.'
translationKey: laravel-exceptions-without-an-sdk
tags: ['PHP', 'Observability']
---

It is Friday, almost six in the afternoon, and someone tells you that checkout is returning errors. You open the logs and find a line: "Payment gateway did not answer in time". Now the questions start. Was it one request or four hundred? Which user? Did it start with the last deploy? Was it a web request or a queued job? A log line is a good start, but it is not an answer.

The usual fix is to install an **SDK**, a kit of code from a vendor that you add to your app and that sends every error to the vendor's servers. It works, but it is one more thing to install, configure, update and trust with your data. This article asks a smaller question: **how far do you get without it?** A small lab answers it with real output, and the rest of the article compares the options.

## Before we start: three words

- **SDK:** a code kit from a vendor that you install in your app. Think of a doorbell camera: you mount it on your door, and it reports to the vendor's app.
- **Stack trace:** the list of calls that led to the error, from the line that failed back to the entry point. It works like a receipt trail: you follow it backwards to see who called whom.
- **Sampling:** keeping only a fraction of the events. Instead of recording every request, you record one in ten, like a survey that asks one visitor in ten.

## The lab

The lab is a small Laravel 13.46.0 app with four routes, all running locally, with no paid service and nothing deployed to any cloud. Each route fails in a different way:

- **unhandled:** the code throws an exception and nobody catches it.
- **handled:** the code catches the exception, calls `report()` and answers the user with a friendly message.
- **job:** a queued job fails inside a worker, later.
- **leaky:** an exception whose message contains a key.

Every request also carries data from Laravel's [Context](https://laravel.com/docs/context), a place to attach values like a user id that follow the request, even into queued jobs. The signed-in user in the examples has the id 42.

## Level 1: just the logs

Laravel writes errors with [Monolog](https://github.com/Seldaek/monolog), and its `stderr` channel sends them to the standard error stream, one JSON object per line. This is the format [Laravel Cloud's logs page](https://cloud.laravel.com/docs/logs) says it reads from standard output or standard error. It is also what any platform can collect from your app without extra code. This is the line for the unhandled route:

```json
{"message":"Payment gateway did not answer in time",
 "context":{"order_id":"ord_1001","waited_ms":8000,"userId":42,
   "exception":{"class":"App\\Exceptions\\PaymentGatewayTimeout","code":0,
                "file":"routes/web.php:9"}},
 "level_name":"ERROR","extra":{"user_id":42,"plan":"pro"}}
```

Laravel already did a lot for free. The user id appeared by itself as `userId`, the data from `Context` appeared under `extra`, and the exception's own `context()` method added the order id. But the lab also showed the limits:

- **No stack trace by default.** The line had 447 bytes and no trace. With `includeStacktraces` turned on, it grew to 6,531 bytes.
- **Handled and unhandled look the same.** The `report()` route and the unhandled route produced almost identical lines.
- **A job failure has no job name.** The line for the failed job had the message and the `Context` data, but the job name, the queue and the attempt were not fields of their own.
- **Secrets travel in the message.** The "leaky" route wrote its key to the log as it was.

## Level 2: the platform reads it for you

[Laravel Cloud has an Issues feature](https://cloud.laravel.com/docs/issues) that turns exceptions into trackable issues, and it asks for no package. According to the docs, it captures every exception Laravel reports in HTTP requests, queued jobs, Artisan commands and scheduled tasks, skipping validation errors and `404` responses. Each occurrence has the class, message, stack trace, the deployment that was running, the user id, details of the request or job, the exception context and the Laravel Context. The feature is free during its beta and only for Laravel PHP apps. It is on by default for new apps, but **off for apps created before it existed**, so an older app needs someone to turn it on in the environment's Issues tab.

How can it work with no package? The lab looked at the framework itself. In `laravel/framework` 13.46.0 there is a class called `Illuminate\Foundation\Cloud\ExceptionReporter`. It does nothing unless the platform sets environment variables (`LARAVEL_CLOUD` and `LARAVEL_CLOUD_EXCEPTIONS`), and then it sends each exception to a local Unix socket. Those names come from reading the source, not from the docs, so treat them as an implementation detail that can change.

I did not touch Laravel Cloud for this article. Instead, the lab set those variables by hand and put a tiny listener on the socket, to play the role of the platform. The same four requests then produced four events. This is the first one, shortened:

```json
{"_cloud_event":"exception","handled":false,"user_id":"42",
 "exception_context":{"order_id":"ord_1001","waited_ms":8000},
 "laravel_context":{"user_id":42,"plan":"pro"},
 "execution_type":"request",
 "execution_context":{"method":"GET","url":".../checkout/unhandled",
   "route":{"path":"/checkout/unhandled","action":"Closure"},
   "headers":{"authorization":["Bearer [13 bytes redacted]"]}},
 "class":"App\\Exceptions\\PaymentGatewayTimeout",
 "trace":[{"file":"routes/web.php","line":9}, "..."]}
```

Compared with the log line, three gaps closed:

- **`handled` is explicit.** The `report()` route came out as `true` and the unhandled one as `false`.
- **The job knows what it is.** Its event had the class `App\Jobs\SendInvoice`, the connection, the queue and the attempt number.
- **Secrets in headers are redacted** inside the app, before anything leaves. The `Authorization` header came out as `Bearer [13 bytes redacted]` and the cookie value as `[3 bytes redacted]`.

Two things did not close. The key in the "leaky" message was still there, because redaction in the docs covers request payload fields, headers and command inputs, not the exception message. And the lab saw one more detail: with this default setup the four exceptions **stopped appearing in stderr**. The reporter has a `stop` option that is `true` by default and tells Laravel to skip the other reporting callbacks. I do not know what a real environment sets, so if you depend on logs, check that your exceptions still show up there.

## Level 3: a package, first party or not

The next step is a package. [Laravel Nightwatch](https://nightwatch.laravel.com/docs/start-guide) is Laravel's own monitoring product. It asks for `composer require laravel/nightwatch`, a token and an agent process that stays running. On Laravel Cloud the [integration](https://cloud.laravel.com/docs/environments#nightwatch-integration) runs the agent for you and injects the settings, including `NIGHTWATCH_REQUEST_SAMPLE_RATE=0.1`. So it samples one request in ten, but the [docs say](https://nightwatch.laravel.com/docs/exceptions) that by default it still captures any request that throws, because the exception sample rate is 100%. Nightwatch counts two exceptions as the same issue when class, code, file and line match, and it offers a [`redactExceptions` callback](https://nightwatch.laravel.com/docs/exceptions) to clean secrets from exception messages.

[Sentry](https://docs.sentry.io/platforms/php/guides/laravel/) is the best-known third-party SDK. It asks for `composer require sentry/sentry-laravel` and a DSN, the address that tells the SDK where to send events. A `composer require --dry-run` in the lab app showed the size of each choice: Nightwatch added 1 package (v1.30.7), Sentry added 6 (`sentry-laravel` 4.31.0 and five dependencies).

The Cloud docs say Issues [works alongside Nightwatch and other tools](https://cloud.laravel.com/docs/issues), so this is not an either-or choice.

![Diagram: an exception in a Laravel app takes three paths. Path 1, the log: the app writes a JSON line to stderr and the platform reads it. Path 2, built-in error monitoring: code already inside laravel/framework sends an event to a local socket and Laravel Cloud shows it as an issue, with no package to install. Path 3, a package: Nightwatch or Sentry is installed with Composer, sends events to its own service, and needs a token or DSN.](/images/posts/laravel-exceptions-without-an-sdk/paths-en.svg)

## Which one to choose

| | Logs only | Cloud Issues | Nightwatch | Sentry SDK |
| --- | --- | --- | --- | --- |
| Packages to install | none | none | 1 | 6 |
| Extra setup | none | turn it on (older apps) | token and agent, automatic on Cloud | a DSN |
| Where it works | any platform | Laravel Cloud, Laravel PHP | Laravel, with guides for several hosts | many languages |
| Beyond exceptions | no | logs and requests are other Cloud pages | requests, jobs, queries, logs | traces, profiling, logs |

My reading is simple. If you only need to know what broke and who it hit, the first two levels already do a lot, and Cloud Issues costs nothing to install. If you also want to see how slow things are, or you run outside Laravel Cloud, a package pays for itself. In my own setup I keep Nightwatch on and Cloud's error monitoring off, and this lab was my way of understanding what Cloud's own error monitoring would add on top.

## What I could not prove

The lab never deployed to Laravel Cloud, so everything about Issues in the interface comes from the docs, and the socket events come from the framework code and my local stand-in. I also did not run Nightwatch or Sentry, because both send data to outside services. Their numbers here are only the package counts.

## To close

An SDK is a tool, not a requirement. Before adding one, read what your platform and your framework already do with an exception. In this lab, the framework alone turned a plain log line into an event with a flag, a job name, a user and redacted headers. Whatever you choose, remember the last lesson of the lab: redaction in Cloud covers payloads, headers and command input, so keep secrets out of exception messages yourself.
