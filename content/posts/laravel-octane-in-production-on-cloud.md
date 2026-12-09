---
title: 'Laravel Octane in production on Laravel Cloud: what changes when the app stays awake'
date: 2026-12-09
description: 'Octane makes a Laravel app more than twice as fast by keeping it in memory. A lab shows the three traps that come with it, and how to turn it on and watch it on Laravel Cloud.'
translationKey: laravel-octane-in-production-on-cloud
tags: ['PHP', 'Performance']
---

You turn on one switch and the app answers more than twice as fast. A week later, a user opens their profile and sees someone else's name. Nobody changed that code. What changed is that the app no longer forgets anything between one request and the next.

That switch is [Laravel Octane](https://laravel.com/docs/octane). On [Laravel Cloud](https://laravel.com/cloud), the platform from the Laravel team that builds and runs Laravel apps for you, it is a single toggle. This article explains what Octane really changes, shows the speed gain and the three traps with numbers from a small lab, and ends with how to turn it on, size it and watch it on Cloud. Everything in the lab ran locally; nothing was deployed anywhere.

## Before we start: three words

- **Worker:** a PHP process (or thread) that handles one request at a time. Think of a cashier: one customer at a time, and a store with four cashiers serves four customers at once.
- **Boot:** everything Laravel does before it can run your code: load the config, register the service providers, build the container. It is like opening the store in the morning: turn on the lights, open the registers, set up the shelves.
- **Static state:** a value stored in a `static` property or variable. It belongs to the process, not to the request, so it lives for as long as the process lives.

## Two ways to serve a request

The classic way to run PHP is [PHP-FPM](https://www.php.net/manual/en/install.fpm.php). It keeps a pool of workers, and for each request a worker boots Laravel, runs your code and then throws everything away. The next request starts from zero. It is a store that opens in the morning, serves one customer and closes again, every time.

That sounds wasteful, and it is. But it is also very safe: whatever your code left lying around disappears at the end of the request.

Octane flips this. It boots Laravel **once per worker**, keeps the app in memory and feeds it one request after another. To do that it needs an application server that can keep PHP running: [FrankenPHP](https://frankenphp.dev/), [Swoole](https://swoole.com/) or [RoadRunner](https://roadrunner.dev/). Laravel Cloud uses FrankenPHP, a PHP server written in Go on top of the Caddy web server, so that is the one the lab used.

![Diagram comparing the two life cycles. On the PHP-FPM line, each request has three steps: boot, the request itself and clean up, repeated for request 1, 2 and 3; every request pays the boot, but nothing survives it. On the Octane line, there is a single boot followed by requests 1 to 6 and more; below them a bar says that memory and static state stay between requests, and at the end the worker restarts after N requests, set by --max-requests. The boot is paid once, and whatever the code keeps survives too](/images/posts/laravel-octane-in-production-on-cloud/lifecycle-en.svg)

The store now stays open all day, and nobody waits for the lights to come on. But if a cashier leaves the last receipt on the counter, the next customer will see it.

## The lab

The lab is a small Laravel 13.46.0 app with Octane 2.27.0 and a handful of routes, each one built to show one behavior. It ran in two ways, with the same code:

- **PHP-FPM:** the official `php:8.4.24-fpm` image with nginx in front, the classic setup.
- **Octane:** the official FrankenPHP 1.13.5 image with PHP 8.4.27.

Each one ran in a container limited to 2 CPUs and 512 MB of memory, with OPcache on, `APP_ENV=production` and the config and routes cached with `php artisan optimize`. The load tool was [wrk](https://github.com/wg/wrk), running on other CPUs so it would not steal time from the server. Every number below comes from the lab output; when a test ran more than once, the number is the median.

## How much faster?

The first test used a route that does almost nothing and returns `{"ok":true}`. Both servers had 4 workers. With one connection at a time, the test measures the time of a single request. With 16, it measures how much the server handles under pressure.

| Test | PHP-FPM | Octane |
| --- | --- | --- |
| 1 connection, requests per second | 434.69 | 1,044.01 |
| 1 connection, median latency | 2.17 ms | 0.92 ms |
| 16 connections, requests per second | 851.07 | 2,029.14 |
| 16 connections, median latency | 18.41 ms | 7.70 ms |
| 16 connections, p99 latency | 26.53 ms | 17.50 ms |

About **2.4 times** more requests per second in both cases, with zero errors. The reason is the boot: on PHP-FPM, more than half of those 2 milliseconds is Laravel getting ready, and Octane simply skips that part.

But be careful with this table. A route that does nothing is the best case for Octane, because the boot is almost all the work. Real requests wait for the database, for the cache, for another API. So the lab ran a second route that waits 20 milliseconds before answering, like a slow query would:

| 16 connections, 20 ms wait | PHP-FPM | Octane |
| --- | --- | --- |
| Requests per second | 176.67 | 187.60 |
| Median latency | 89.99 ms | 84.97 ms |

Now the gain is about **6%**. The boot is still saved, but it became a small slice of each request. The lesson: Octane removes a fixed cost of a few milliseconds per request. If your requests take 15 ms, that is a big deal. If they take 800 ms because of a heavy query, fix the query first.

## Trap 1: a static that remembers the wrong user

Here is code that looks harmless. It "caches" the current user in a static property, so the app does not look it up twice in the same request:

```php
final class Registry
{
    public static ?string $cachedUser = null;

    // Fine on PHP-FPM, a leak on Octane.
    public static function currentUser(Request $request): string
    {
        return self::$cachedUser ??= (string) $request->query('user', 'anonymous');
    }
}
```

The test ran the servers with **one worker** so every request would land on the same one, and sent three requests in a row, as `user-1`, `user-2` and `user-3`:

```text
PHP-FPM  asked=user-1  app_thinks=user-1
PHP-FPM  asked=user-2  app_thinks=user-2
PHP-FPM  asked=user-3  app_thinks=user-3
Octane   asked=user-1  app_thinks=user-1
Octane   asked=user-2  app_thinks=user-1
Octane   asked=user-3  app_thinks=user-1
```

On Octane, `user-2` and `user-3` are treated as `user-1`. In a real app, that is one customer seeing another customer's data. The lab also counted the requests each worker handled: on PHP-FPM the counter was always 1, because each request started from scratch; on Octane it went from 1 to 12 over the test, the same worker the whole time.

The fix is to keep per-request data **in the request**, not in the class. Pass the value as an argument, read it from `$request`, or use a binding that Octane resets between requests (more on that next).

## Trap 2: a singleton that holds an old request

The second trap is the one the [Octane docs](https://laravel.com/docs/octane#dependency-injection-and-octane) warn about: a singleton that receives the request in its constructor.

```php
$this->app->singleton(Greeter::class, fn (Application $app) => new Greeter($app['request']));
```

The lab found a detail here that is worth knowing. When this singleton was first created **inside a request**, it behaved well on Octane: each of the three users got their own id back. That happens because Octane gives every request a fresh copy of the container (the `Worker` class clones the app before handling it), so whatever a request resolves is thrown away at the end.

The problem shows up when the singleton is created **during boot**. That happens when a service provider uses it in `boot()`, or when someone adds it to the `warm` list in `config/octane.php` to make the first request faster. The lab did the second one:

```text
Octane   asked=user-1  app_thinks=anonymous
Octane   asked=user-2  app_thinks=anonymous
Octane   asked=user-3  app_thinks=anonymous
```

The singleton kept the request that existed when the worker booted, which had no user at all, and showed it to everybody. On PHP-FPM the same code returned the right id every time.

The docs list three ways out, and the lab's safe route used the last one:

- **Do not make it a singleton:** use `bind`, so every resolution gets a new object.
- **Inject a resolver:** pass `fn () => $app['request']` instead of the request, so the object always asks for the current one.
- **Pass the data to the method:** `$greeter->user($request->query('user'))`. The object keeps no request at all. This is the simplest and the one the docs recommend most.

The same care applies to the config repository and to the container itself. The global helpers `config()`, `request()` and `app()` always return the current instance, so they are safe to call at runtime.

## Trap 3: memory that only goes up

The third trap is slower. The Octane docs give the classic example: a controller that appends to a static array on every request. On PHP-FPM the array dies at the end of the request. On Octane it keeps growing.

The lab's leaky route kept about 50 KB per request in a static array and received 2,000 requests, with one worker. It sampled the worker's memory every 100 requests:

![Line chart of worker memory over 2,000 requests. The PHP-FPM line stays flat near zero, at 801 KB. The Octane line with no recycling grows in a straight line from about 10 MB to about 110 MB. The Octane line with --max-requests=500 grows from about 10 MB to about 26 MB and then drops back to about 1 MB, in a sawtooth that repeats every 500 requests](/images/posts/laravel-octane-in-production-on-cloud/memory-en.svg)

- **PHP-FPM:** 801 KB in every sample. Nothing survives.
- **Octane with no recycling:** from 10,661 KB to 112,951 KB, about 5.4 MB more every 100 requests. The whole container went from 88 MB to 191 MB. With 512 MB, it is only a matter of time.
- **Octane with `--max-requests=500`:** the worker grew to about 26 MB and was then replaced by a fresh one, back to 1,128 KB.

That last line is Octane's safety net. The docs say Octane restarts each worker gracefully after **500 requests** by default, and the `--max-requests` option changes that number. It does not fix the leak; it only limits how far it can go, like emptying a leaking bucket before it overflows. The real fix is to find the static array and remove it.

One detail the lab found in the Octane source: on FrankenPHP, `--max-requests=0` does **not** mean "never restart". The worker loop runs while the counter is below the limit, so zero ends it right away. If you want a very high limit, use a very high number.

## Turning it on in Laravel Cloud

On Cloud, the steps are short, and the [compute docs](https://laravel.com/cloud/docs/compute#laravel-octane) cover them:

1. Add Octane to the app with `composer require laravel/octane`. Cloud checks that the package is installed before letting you enable it.
2. Open the App cluster in the environment's canvas and turn on **Use Octane as runtime**.
3. Save and deploy. Cloud builds, configures and serves the app with Octane and FrankenPHP.

The [Laravel deploy guide](https://laravel.com/cloud/docs/deploy-guides/laravel) adds one tip that matters even more with Octane: put `php artisan optimize` in the **build commands**, so the cached config and routes are baked into the image, and keep the deploy commands for things like `php artisan migrate --force`.

### How many workers you get

This is where Octane on Cloud surprises people. For PHP-FPM, Cloud estimates about 30 MB per worker, so a 512 MB replica runs 17 workers. With Octane, each replica runs **a third** of that count by default: a 512 MB replica runs 5 Octane workers. My reading is that each Octane worker keeps a whole Laravel app in memory, so Cloud budgets more memory for each one.

You can change the count with the `LARAVEL_CLOUD_OCTANE_WORKERS` environment variable, and Cloud caps it at one less than the FPM count for the instance size. Each Octane worker still handles one request at a time, and Cloud's HTTP autoscaling adds replicas once every worker is busy.

Fewer, faster workers work well for light requests. For requests that mostly wait on I/O, remember the 20 ms test: the speed per worker barely changes, and 5 workers serve fewer requests at once than 17.

### Deploys, sleeping and waking up

Every deploy starts new workers. Cloud brings the new deployment up with zero downtime and gracefully ends the old one, so a slow leak is reset on every deploy. That is good, and also a trap: an app that deploys every day may hide a leak that shows up on the first long weekend without deploys.

Cloud can also **scale to zero**, putting the app to sleep when no request arrives within a time limit (the Cloud API still calls this setting hibernation). The docs say new Flex sizes wake up in under 500 milliseconds. With Octane, the first request after waking also pays the boot of the workers. The lab measured this locally: from the container starting to the first successful answer, the median was 1.95 s for PHP-FPM and 2.47 s for Octane. Those numbers include starting the container, so they are not Cloud's wake time, but they show the direction: Octane takes a bit longer to wake up and is faster from then on.

### Watching it in production

The **Metrics** tab of the environment has what you need to catch the traps above, as the [compute metrics docs](https://laravel.com/cloud/docs/metrics/compute) describe:

- **Memory (MEM):** follows the busiest replica. The docs say it plainly: memory that climbs steadily without dropping between deployments often points to a leak, especially with runtimes that keep the app in memory, like Octane. That is the red line in the lab's chart.
- **Web workers:** with Octane, the chart shows **Total** (how many FrankenPHP workers started) instead of **Limit**. When **Active** stays close to the total, requests are waiting in line.

The memory chart catches trap 3. Traps 1 and 2 show up in no chart: the app answers fast, with status 200, just with the wrong data. Those you catch with tests and code review.

## A checklist before you flip the switch

- **Search for `static`** in your code and in the packages you wrote. Anything that holds request data (user, tenant, locale, cart) is a candidate for trap 1.
- **Read your service providers:** any singleton that receives `$app['request']`, the config repository or the container in its constructor, and is used during boot or listed in `warm`, is trap 2.
- **Test with one worker:** run `php artisan octane:start --workers=1` locally and send requests as two different users in a row. It is the cheapest way to see a leak, and it is exactly what the lab did.
- **Keep `--max-requests` on:** treat it as a seat belt, not as the fix.
- **Measure your real routes:** the 2.4 times gain is for an empty route. Run your slowest real route before and after.
- **Watch MEM after a quiet period:** look at the memory chart after a few days without deploys.

## What the lab could not prove

The lab ran locally, not on Cloud. Graviton servers, real wake times, autoscaling and the worker counts above come from the docs, not from the lab. The Cloud docs I read also do not say which `--max-requests` value Cloud uses for Octane, so I did not assume one. Proving those would need a real deploy.

## To close

Octane is not magic, and it is not dangerous either. It removes the cost of booting Laravel on every request, which the lab measured at about 2.4 times more throughput on a light route and about 6% on a route that waits 20 ms. In exchange, the app stops forgetting. Static properties, singletons built at boot and arrays that only grow now live as long as the worker.

On Laravel Cloud the switch is one toggle, the server is FrankenPHP, and the worker count is a third of what PHP-FPM would get. The work that remains is yours: keep request data in the request, keep `--max-requests` as a safety net and keep an eye on the memory chart.

Have you ever been bitten by a static on Octane? Tell me in the comments or call me on LinkedIn.

## Sources

- [Laravel Octane documentation](https://laravel.com/docs/octane)
- [Laravel Cloud: compute, Octane and autoscaling](https://laravel.com/cloud/docs/compute)
- [Laravel Cloud: Laravel deploy guide](https://laravel.com/cloud/docs/deploy-guides/laravel)
- [Laravel Cloud: deployments](https://laravel.com/cloud/docs/deployments)
- [Laravel Cloud: compute metrics](https://laravel.com/cloud/docs/metrics/compute)
- [FrankenPHP](https://frankenphp.dev/)
- [Swoole](https://swoole.com/)
- [RoadRunner](https://roadrunner.dev/)
- [PHP: FastCGI Process Manager (FPM)](https://www.php.net/manual/en/install.fpm.php)
- [wrk on GitHub](https://github.com/wg/wrk)
