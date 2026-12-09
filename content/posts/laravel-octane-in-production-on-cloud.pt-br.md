---
title: 'Laravel Octane em produção no Laravel Cloud: o que muda quando a aplicação fica acordada'
date: 2026-12-09
description: 'O Octane deixa uma aplicação Laravel mais de duas vezes mais rápida ao mantê-la na memória. Um laboratório mostra as três armadilhas que vêm junto e como ligar e acompanhar no Laravel Cloud.'
translationKey: laravel-octane-in-production-on-cloud
tags: ['PHP', 'Performance']
---

Você liga uma chave e a aplicação passa a responder mais de duas vezes mais rápido. Uma semana depois, um usuário abre o perfil e vê o nome de outra pessoa. Ninguém mexeu naquele código. O que mudou é que a aplicação não esquece mais nada entre um request e o próximo.

Essa chave é o [Laravel Octane](https://laravel.com/docs/octane). No [Laravel Cloud](https://laravel.com/cloud), a plataforma do time do Laravel que faz o build e roda aplicações Laravel para você, ele é um único botão. Este artigo explica o que o Octane muda de verdade, mostra o ganho de velocidade e as três armadilhas com números de um pequeno laboratório, e fecha com como ligar, dimensionar e acompanhar no Cloud. Tudo no laboratório rodou localmente; nada foi para o ar em lugar nenhum.

## Antes de começar: três palavras

- **Worker:** um processo (ou thread) PHP que atende um request por vez. Pense num caixa de loja: um cliente por vez, e uma loja com quatro caixas atende quatro clientes ao mesmo tempo.
- **Boot:** tudo o que o Laravel faz antes de conseguir rodar o seu código: carregar a configuração, registrar os service providers, montar o container. É como abrir a loja de manhã: acender as luzes, abrir os caixas, arrumar as prateleiras.
- **Estado static:** um valor guardado numa propriedade ou variável `static`. Ele pertence ao processo, não ao request, então vive enquanto o processo viver.

## Dois jeitos de atender um request

O jeito clássico de rodar PHP é o [PHP-FPM](https://www.php.net/manual/pt_BR/install.fpm.php). Ele mantém um grupo de workers, e a cada request um worker faz o boot do Laravel, roda o seu código e depois joga tudo fora. O próximo request começa do zero. É uma loja que abre de manhã, atende um cliente e fecha de novo, toda vez.

Parece desperdício, e é. Mas também é muito seguro: o que o seu código deixou largado some no fim do request.

O Octane inverte isso. Ele faz o boot do Laravel **uma vez por worker**, mantém a aplicação na memória e entrega um request atrás do outro para ela. Para isso, precisa de um servidor de aplicação que consiga manter o PHP rodando: [FrankenPHP](https://frankenphp.dev/), [Swoole](https://swoole.com/) ou [RoadRunner](https://roadrunner.dev/). O Laravel Cloud usa o FrankenPHP, um servidor PHP escrito em Go em cima do servidor web Caddy, então foi esse que o laboratório usou.

![Diagrama comparando os dois ciclos de vida. Na linha do PHP-FPM, cada request tem três etapas: boot, o request em si e a limpeza, repetidas para os requests 1, 2 e 3; todo request paga o boot, mas nada sobrevive a ele. Na linha do Octane, há um único boot seguido dos requests 1 a 6 e mais; embaixo deles, uma barra diz que a memória e o estado static ficam entre os requests e, no fim, o worker reinicia depois de N requests, definido pelo --max-requests. O boot é pago uma vez, e o que o código guarda também sobrevive](/images/posts/laravel-octane-in-production-on-cloud/lifecycle-pt.svg)

Agora a loja fica aberta o dia todo, e ninguém espera as luzes acenderem. Mas, se um caixa esquecer o último recibo no balcão, o próximo cliente vai ver.

## O laboratório

O laboratório é uma pequena aplicação Laravel 13.46.0 com Octane 2.27.0 e algumas rotas, cada uma feita para mostrar um comportamento. Ele rodou de dois jeitos, com o mesmo código:

- **PHP-FPM:** a imagem oficial `php:8.4.24-fpm` com nginx na frente, o setup clássico.
- **Octane:** a imagem oficial do FrankenPHP 1.13.5 com PHP 8.4.27.

Cada um rodou num contêiner limitado a 2 CPUs e 512 MB de memória, com OPcache ligado, `APP_ENV=production` e a configuração e as rotas em cache com `php artisan optimize`. A ferramenta de carga foi o [wrk](https://github.com/wg/wrk), rodando em outras CPUs para não roubar tempo do servidor. Todo número abaixo vem da saída do laboratório; quando um teste rodou mais de uma vez, o número é a mediana.

## Quanto mais rápido?

O primeiro teste usou uma rota que quase não faz nada e devolve `{"ok":true}`. Os dois servidores tinham 4 workers. Com uma conexão por vez, o teste mede o tempo de um request sozinho. Com 16, mede quanto o servidor aguenta sob pressão.

| Teste | PHP-FPM | Octane |
| --- | --- | --- |
| 1 conexão, requests por segundo | 434,69 | 1.044,01 |
| 1 conexão, latência mediana | 2,17 ms | 0,92 ms |
| 16 conexões, requests por segundo | 851,07 | 2.029,14 |
| 16 conexões, latência mediana | 18,41 ms | 7,70 ms |
| 16 conexões, latência p99 | 26,53 ms | 17,50 ms |

Cerca de **2,4 vezes** mais requests por segundo nos dois casos, com zero erros. O motivo é o boot: no PHP-FPM, mais da metade desses 2 milissegundos é o Laravel se preparando, e o Octane simplesmente pula essa parte.

Mas cuidado com essa tabela. Uma rota que não faz nada é o melhor caso para o Octane, porque o boot é quase todo o trabalho. Requests de verdade esperam pelo banco, pelo cache, por outra API. Então o laboratório rodou uma segunda rota, que espera 20 milissegundos antes de responder, como faria uma query lenta:

| 16 conexões, espera de 20 ms | PHP-FPM | Octane |
| --- | --- | --- |
| Requests por segundo | 176,67 | 187,60 |
| Latência mediana | 89,99 ms | 84,97 ms |

Agora o ganho fica em uns **6%**. O boot continua sendo economizado, mas virou uma fatia pequena de cada request. A lição: o Octane tira um custo fixo de alguns milissegundos por request. Se os seus requests levam 15 ms, isso faz muita diferença. Se levam 800 ms por causa de uma query pesada, arrume a query primeiro.

## Armadilha 1: um static que lembra do usuário errado

Aqui vai um código que parece inofensivo. Ele faz "cache" do usuário atual numa propriedade static, para a aplicação não buscar duas vezes no mesmo request:

```php
final class Registry
{
    public static ?string $cachedUser = null;

    // Tudo bem no PHP-FPM, um vazamento no Octane.
    public static function currentUser(Request $request): string
    {
        return self::$cachedUser ??= (string) $request->query('user', 'anonymous');
    }
}
```

O teste rodou os servidores com **um worker**, para todo request cair no mesmo, e mandou três requests seguidos, como `user-1`, `user-2` e `user-3`:

```text
PHP-FPM  asked=user-1  app_thinks=user-1
PHP-FPM  asked=user-2  app_thinks=user-2
PHP-FPM  asked=user-3  app_thinks=user-3
Octane   asked=user-1  app_thinks=user-1
Octane   asked=user-2  app_thinks=user-1
Octane   asked=user-3  app_thinks=user-1
```

No Octane, `user-2` e `user-3` são tratados como `user-1`. Numa aplicação de verdade, é um cliente vendo os dados de outro. O laboratório também contou os requests que cada worker atendeu: no PHP-FPM o contador foi sempre 1, porque cada request começou do zero; no Octane ele foi de 1 a 12 ao longo do teste, o mesmo worker o tempo todo.

A correção é guardar dado de request **no request**, não na classe. Passe o valor como argumento, leia de `$request` ou use um binding que o Octane recria entre requests (já, já falo disso).

## Armadilha 2: um singleton que segura um request antigo

A segunda armadilha é a que a [documentação do Octane](https://laravel.com/docs/octane#dependency-injection-and-octane) avisa: um singleton que recebe o request no construtor.

```php
$this->app->singleton(Greeter::class, fn (Application $app) => new Greeter($app['request']));
```

O laboratório achou um detalhe aqui que vale conhecer. Quando esse singleton foi criado pela primeira vez **dentro de um request**, ele se comportou bem no Octane: cada um dos três usuários recebeu o próprio id. Isso acontece porque o Octane dá a cada request uma cópia nova do container (a classe `Worker` clona a aplicação antes de atender), então o que um request resolve é jogado fora no fim.

O problema aparece quando o singleton é criado **durante o boot**. Isso acontece quando um service provider usa ele no `boot()`, ou quando alguém coloca ele na lista `warm` do `config/octane.php` para deixar o primeiro request mais rápido. O laboratório fez a segunda opção:

```text
Octane   asked=user-1  app_thinks=anonymous
Octane   asked=user-2  app_thinks=anonymous
Octane   asked=user-3  app_thinks=anonymous
```

O singleton guardou o request que existia quando o worker fez o boot, que não tinha usuário nenhum, e mostrou esse request para todo mundo. No PHP-FPM, o mesmo código devolveu o id certo todas as vezes.

A documentação lista três saídas, e a rota segura do laboratório usou a última:

- **Não use singleton:** use `bind`, para cada resolução ganhar um objeto novo.
- **Injete um resolver:** passe `fn () => $app['request']` em vez do request, para o objeto sempre pedir o atual.
- **Passe o dado para o método:** `$greeter->user($request->query('user'))`. O objeto não guarda request nenhum. É a mais simples e a que a documentação mais recomenda.

O mesmo cuidado vale para o repositório de configuração e para o próprio container. Os helpers globais `config()`, `request()` e `app()` sempre devolvem a instância atual, então são seguros de chamar durante a execução.

## Armadilha 3: memória que só sobe

A terceira armadilha é mais lenta. A documentação do Octane dá o exemplo clássico: um controller que adiciona itens num array static a cada request. No PHP-FPM, o array morre no fim do request. No Octane, ele continua crescendo.

A rota com vazamento do laboratório guardava uns 50 KB por request num array static e recebeu 2.000 requests, com um worker. Ela registrou a memória do worker a cada 100 requests:

![Gráfico de linhas da memória do worker ao longo de 2.000 requests. A linha do PHP-FPM fica reta perto de zero, em 801 KB. A linha do Octane sem reciclar cresce em linha reta de uns 10 MB até uns 110 MB. A linha do Octane com --max-requests=500 cresce de uns 10 MB até uns 26 MB e depois cai de volta para cerca de 1 MB, num dente de serra que se repete a cada 500 requests](/images/posts/laravel-octane-in-production-on-cloud/memory-pt.svg)

- **PHP-FPM:** 801 KB em todas as amostras. Nada sobrevive.
- **Octane sem reciclar:** de 10.661 KB para 112.951 KB, uns 5,4 MB a mais a cada 100 requests. O contêiner inteiro foi de 88 MB para 191 MB. Com 512 MB, é questão de tempo.
- **Octane com `--max-requests=500`:** o worker chegou a uns 26 MB e foi trocado por um novo, de volta a 1.128 KB.

Essa última linha é a rede de proteção do Octane. A documentação diz que o Octane reinicia cada worker com calma depois de **500 requests** por padrão, e a opção `--max-requests` muda esse número. Isso não corrige o vazamento; só limita até onde ele vai, como esvaziar um balde furado antes de transbordar. A correção de verdade é achar o array static e tirar ele de lá.

Um detalhe que o laboratório achou no código do Octane: no FrankenPHP, `--max-requests=0` **não** quer dizer "nunca reiniciar". O loop do worker roda enquanto o contador está abaixo do limite, então zero termina na hora. Se você quer um limite muito alto, use um número muito alto.

## Ligando no Laravel Cloud

No Cloud, os passos são curtos, e a [documentação de compute](https://laravel.com/cloud/docs/compute#laravel-octane) cobre todos:

1. Adicione o Octane à aplicação com `composer require laravel/octane`. O Cloud confere se o pacote está instalado antes de deixar você ligar.
2. Abra o App cluster no canvas do ambiente e ligue **Use Octane as runtime**.
3. Salve e faça o deploy. O Cloud faz o build, configura e serve a aplicação com Octane e FrankenPHP.

O [guia de deploy do Laravel](https://laravel.com/cloud/docs/deploy-guides/laravel) traz uma dica que importa ainda mais com o Octane: coloque `php artisan optimize` nos **build commands**, para a configuração e as rotas em cache irem junto na imagem, e deixe os deploy commands para coisas como `php artisan migrate --force`.

### Quantos workers você ganha

É aqui que o Octane no Cloud surpreende. Para o PHP-FPM, o Cloud estima uns 30 MB por worker, então uma réplica de 512 MB roda 17 workers. Com o Octane, cada réplica roda **um terço** disso por padrão: uma réplica de 512 MB roda 5 workers do Octane. A minha leitura é que cada worker do Octane mantém uma aplicação Laravel inteira na memória, então o Cloud reserva mais memória para cada um.

Você pode mudar a quantidade com a variável de ambiente `LARAVEL_CLOUD_OCTANE_WORKERS`, e o Cloud limita o valor a um a menos que a quantidade do FPM para o tamanho da instância. Cada worker do Octane continua atendendo um request por vez, e o autoscaling por tráfego HTTP do Cloud adiciona réplicas quando todos os workers estão ocupados.

Poucos workers rápidos funcionam bem para requests leves. Para requests que passam a maior parte do tempo esperando I/O, lembre do teste de 20 ms: a velocidade por worker quase não muda, e 5 workers atendem menos requests ao mesmo tempo que 17.

### Deploys, dormir e acordar

Todo deploy sobe workers novos. O Cloud coloca o novo deploy no ar sem downtime e encerra o antigo com calma, então um vazamento lento é zerado a cada deploy. Isso é bom, e também é uma armadilha: uma aplicação que faz deploy todo dia pode esconder um vazamento que só aparece no primeiro feriado prolongado sem deploy.

O Cloud também pode fazer **scale to zero**, colocando a aplicação para dormir quando nenhum request chega dentro de um tempo limite (a API do Cloud ainda chama essa configuração de hibernation). A documentação diz que os tamanhos Flex novos acordam em menos de 500 milissegundos. Com o Octane, o primeiro request depois de acordar também paga o boot dos workers. O laboratório mediu isso localmente: do contêiner começando até a primeira resposta com sucesso, a mediana foi 1,95 s para o PHP-FPM e 2,47 s para o Octane. Esses números incluem subir o contêiner, então não são o tempo de acordar do Cloud, mas mostram a direção: o Octane demora um pouco mais para acordar e é mais rápido dali em diante.

### Acompanhando em produção

A aba **Metrics** do ambiente tem o que você precisa para pegar as armadilhas acima, como descreve a [documentação de métricas de compute](https://laravel.com/cloud/docs/metrics/compute):

- **Memória (MEM):** acompanha a réplica mais ocupada. A documentação diz com todas as letras: memória que sobe sem parar e não cai entre deploys costuma indicar um vazamento, principalmente em runtimes que mantêm a aplicação na memória, como o Octane. É a linha vermelha do gráfico do laboratório.
- **Web workers:** com o Octane, o gráfico mostra **Total** (quantos workers do FrankenPHP subiram) em vez de **Limit**. Quando **Active** fica perto do total, os requests estão esperando na fila.

O gráfico de memória pega a armadilha 3. As armadilhas 1 e 2 não aparecem em gráfico nenhum: a aplicação responde rápido, com status 200, só que com o dado errado. Essas você pega com teste e revisão de código.

## Um checklist antes de ligar a chave

- **Procure `static`** no seu código e nos pacotes que você escreveu. Tudo que guarda dado de request (usuário, tenant, idioma, carrinho) é candidato à armadilha 1.
- **Leia os seus service providers:** qualquer singleton que recebe `$app['request']`, o repositório de configuração ou o container no construtor, e é usado no boot ou está na lista `warm`, é a armadilha 2.
- **Teste com um worker:** rode `php artisan octane:start --workers=1` localmente e mande requests como dois usuários diferentes em seguida. É o jeito mais barato de ver um vazamento, e é exatamente o que o laboratório fez.
- **Mantenha o `--max-requests` ligado:** trate como cinto de segurança, não como a correção.
- **Meça as suas rotas de verdade:** o ganho de 2,4 vezes é de uma rota vazia. Rode a sua rota real mais lenta antes e depois.
- **Olhe o MEM depois de um período parado:** confira o gráfico de memória depois de alguns dias sem deploy.

## O que o laboratório não conseguiu provar

O laboratório rodou localmente, não no Cloud. Servidores Graviton, tempo real de acordar, autoscaling e as quantidades de workers acima vêm da documentação, não do laboratório. A documentação do Cloud que eu li também não diz qual valor de `--max-requests` o Cloud usa para o Octane, então eu não assumi nenhum. Provar isso exigiria um deploy de verdade.

## Para fechar

O Octane não é mágica, e também não é perigoso. Ele tira o custo de fazer o boot do Laravel a cada request, o que o laboratório mediu como cerca de 2,4 vezes mais vazão numa rota leve e uns 6% numa rota que espera 20 ms. Em troca, a aplicação para de esquecer. Propriedades static, singletons criados no boot e arrays que só crescem agora vivem enquanto o worker viver.

No Laravel Cloud, a chave é um botão, o servidor é o FrankenPHP e a quantidade de workers é um terço da que o PHP-FPM teria. O trabalho que sobra é seu: guardar dado de request no request, manter o `--max-requests` como rede de proteção e ficar de olho no gráfico de memória.

Você já levou uma mordida de um static no Octane? Me conta nos comentários ou me chama no LinkedIn.

## Fontes

- [Documentação do Laravel Octane](https://laravel.com/docs/octane)
- [Laravel Cloud: compute, Octane e autoscaling](https://laravel.com/cloud/docs/compute)
- [Laravel Cloud: guia de deploy do Laravel](https://laravel.com/cloud/docs/deploy-guides/laravel)
- [Laravel Cloud: deployments](https://laravel.com/cloud/docs/deployments)
- [Laravel Cloud: métricas de compute](https://laravel.com/cloud/docs/metrics/compute)
- [FrankenPHP](https://frankenphp.dev/)
- [Swoole](https://swoole.com/)
- [RoadRunner](https://roadrunner.dev/)
- [PHP: FastCGI Process Manager (FPM)](https://www.php.net/manual/pt_BR/install.fpm.php)
- [wrk no GitHub](https://github.com/wg/wrk)
