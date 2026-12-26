---
title: '12 fatores: um app que abre a própria porta'
date: 2027-01-11
description: 'Fator VII da série Doze fatores na prática: por que um app deve escutar pedidos por conta própria, numa porta, em vez de depender de um servidor web configurado fora dele, mostrado com nginx, php-fpm e PHP puro.'
translationKey: twelve-factor-port-binding
series: ['Doze fatores na prática']
series_weight: 7
tags: ['Arquitetura', 'PHP']
---

Um time quer rodar uma segunda cópia de um app no mesmo servidor, para testar uma versão nova ao lado da antiga. O código é o mesmo, então deveria ser simples: iniciar de novo. Mas a segunda cópia se recusa a iniciar. A porta já está em uso. E a porta não está escrita em lugar nenhum do app. Ela está escrita num arquivo de configuração do servidor web que mora fora do código, junto com a pasta onde o app está instalado. Para rodar a segunda cópia, alguém precisa copiar esse arquivo, mudar a porta, mudar a pasta e mudar o endereço onde os processos PHP escutam.

É um problema pequeno, mas mostra um maior: o app não controla totalmente como ele é alcançado. Parte do que faz dele "um serviço na rede" mora fora dele.

Este é o sétimo artigo da série **Doze fatores na prática**. O [primeiro](/pt-br/posts/twelve-factor-codebase/) tratou do fator I, base de código. O [segundo](/pt-br/posts/twelve-factor-dependencies/) tratou do fator II, dependências. O [terceiro](/pt-br/posts/twelve-factor-config/) tratou do fator III, configuração. O [quarto](/pt-br/posts/twelve-factor-backing-services/) tratou do fator IV, serviços de apoio. O [quinto](/pt-br/posts/twelve-factor-build-release-run/) tratou do fator V, build, release, run. O [sexto](/pt-br/posts/twelve-factor-processes/) tratou do fator VI, processos, e mostrou por que o app não deve guardar nada dentro dos seus processos. Agora é a vez do fator VII, **vínculo de porta (port binding)**: por que o app deve escutar pedidos por conta própria, numa porta, em vez de depender de um servidor web configurado fora dele.

## Antes de começar: seis palavras

- **Porta:** uma porta numerada numa máquina. Um programa que quer receber pedidos pela rede escolhe uma porta e fica esperando ali. Por exemplo, o tráfego web costuma chegar na porta 80 ou 443.
- **Escutar numa porta (bind):** tomar uma porta para si. Quando um programa faz bind na porta 8080, ele passa a ser quem recebe o que chega nessa porta.
- **Servidor web:** um programa que recebe pedidos HTTP e decide o que fazer com eles, como o [nginx](https://nginx.org/) (um servidor web muito usado).
- **php-fpm:** o PHP FastCGI Process Manager, um conjunto de processos PHP que esperam trabalho de um servidor web. Ele faz parte do [PHP](https://www.php.net/).
- **FastCGI:** o protocolo que um servidor web usa para passar um pedido ao php-fpm. Não é HTTP. O php-fpm não fala HTTP com o mundo externo.
- **Autossuficiente:** leva consigo tudo o que precisa para fazer o seu trabalho. Aqui, um app que consegue receber pedidos HTTP sem que outro programa seja configurado para ele.

## O que o fator VII diz

O texto original começa descrevendo como apps web eram muitas vezes publicados: dentro de um container de servidor web. Um app Java podia rodar dentro do [Apache Tomcat](https://tomcat.apache.org/), por exemplo. Em PHP, a configuração comum é parecida no espírito: o nginx recebe o pedido HTTP e o passa ao php-fpm, que executa o código.

O fator diz que um app doze fatores é **completamente autossuficiente**. Ele não depende de um servidor web injetado no ambiente de execução para criar um serviço web. Em vez disso, **o app web exporta HTTP como um serviço escutando numa porta**, e atende os pedidos que chegam nessa porta.

O texto original acrescenta duas observações:

- No desenvolvimento local, quem desenvolve acessa o app numa URL como `http://localhost:5000/`. Em produção, uma camada de roteamento envia os pedidos de um endereço público para os processos que escutam nas portas.
- Isso normalmente é feito declarando a biblioteca do servidor como uma dependência ([fator II](/pt-br/posts/twelve-factor-dependencies/)). O código do servidor faz parte do app, não do ambiente.

E uma consequência: **escutar numa porta também significa que um app pode se tornar um serviço de apoio para outro app**, fornecendo a sua URL como identificador do recurso na configuração do app que o usa. Isso se conecta ao [fator IV](/pt-br/posts/twelve-factor-backing-services/).

Uma analogia ajuda. Pense numa loja. No modelo injetado, a loja é uma sala dentro de um shopping. O shopping decide qual porta a loja usa, para onde as placas apontam e o que acontece se a loja mudar de andar. No modelo de vínculo de porta, a loja tem a sua própria porta para a rua, com o seu próprio número. Ela pode mudar de rua e continuar funcionando, porque a porta vai junto com ela.

![Diagrama: um cliente manda um pedido HTTP ao nginx, que é dono da porta e da pasta. O nginx passa o pedido por FastCGI ao php-fpm, que executa o código PHP. O código do app não conhece a porta. Abaixo, uma caixa com a configuração do nginx e o pool do php-fpm, com portas, pasta e script, aponta para o nginx e o php-fpm](/images/posts/twelve-factor-port-binding/injected-pt.svg)

## A configuração comum em PHP

Por muitos anos, o jeito usual de colocar um app PHP no ar foi nginx (ou Apache) mais php-fpm. Funciona bem, e roda uma quantidade enorme de sites. Mas nessa configuração, o app não escuta HTTP. O servidor web escuta.

A configuração do nginx decide:

- qual porta recebe os pedidos;
- qual pasta contém o app;
- qual arquivo PHP roda para cada pedido;
- onde o php-fpm está escutando.

O código do app não sabe nada disso. Se a porta muda, ou a pasta muda de lugar, a mudança acontece fora do app.

Isso não é uma crítica ao nginx ou ao php-fpm. São ferramentas sólidas. O ponto do fator é sobre **onde o conhecimento mora**: dentro do app, ou no ambiente em volta dele.

## O laboratório: o mesmo app, de dois jeitos

O laboratório tem um app pequeno em PHP puro. Sem framework. Ele tem três rotas:

- `/` diz quem respondeu: o runtime, o ID do processo e a porta;
- `/price` devolve um preço com imposto;
- `/checkout` pede o preço a outro app, o serviço de preços, e soma o frete.

O mesmo código rodou de dois jeitos:

1. **Atrás do nginx e do php-fpm.** O nginx 1.26 recebeu HTTP, e o php-fpm 8.4 executou o código.
2. **Autossuficiente.** Um pequeno script de início lê a variável de ambiente `PORT` e inicia o [servidor web embutido do PHP](https://www.php.net/manual/en/features.commandline.webserver.php) (um servidor web pequeno que vem com o PHP) nessa porta. O servidor embutido é para desenvolvimento, mas mostra a ideia. Em produção, a mesma ideia aparece em ferramentas como o [FrankenPHP](https://frankenphp.dev/) (um servidor de aplicação para PHP), o [RoadRunner](https://roadrunner.dev/) (um servidor de aplicação para PHP) e o [Hyperf](https://hyperf.wiki/) (um framework PHP cujo servidor HTTP escuta na própria porta).

Tudo rodou numa única máquina, no endereço de loopback.

## Atrás do nginx e do php-fpm

O primeiro teste iniciou o php-fpm e o nginx, e mandou pedidos pelo nginx:

```text
GET http://127.0.0.1:18780/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126203,"port":18780}  [HTTP 200]
GET http://127.0.0.1:18780/price?amount=200  {"amount":200,"with_tax":220,"served_by_pid":126202}  [HTTP 200]
```

Funciona. Mas veja de onde vem a porta. Ela está na configuração do nginx, junto com a pasta e o script:

```text
listen 127.0.0.1:18780;
root /workspace/labs/twelve-factor-port-binding/app;
fastcgi_param SCRIPT_FILENAME $document_root/index.php;
fastcgi_pass 127.0.0.1:18790;
```

O app em si não fala HTTP. O teste mandou um pedido HTTP direto ao php-fpm:

```text
curl exit code 56 (56 = connection reset by peer)
```

O php-fpm fechou a conexão. Ele só entende FastCGI, o protocolo que o nginx usa para falar com ele.

### Uma segunda cópia

Depois o teste tentou iniciar uma segunda cópia com a mesma configuração, como o time da abertura do artigo:

```text
-- start a second nginx with the same config (same HTTP port 18780):
nginx: [emerg] bind() to 127.0.0.1:18780 failed (98: Address already in use)
-- start a second php-fpm pool with the same config (same FastCGI port 18790):
ERROR: unable to bind listening socket for address '127.0.0.1:18790': Address already in use (98)
ERROR: FPM initialization failed
```

Os dois recusaram. Para rodar a segunda cópia, o teste precisou escrever uma segunda configuração do nginx e um segundo pool do php-fpm, com portas novas:

```text
started php-fpm pool b on 127.0.0.1:18791 (pid 126505)
started nginx b on 127.0.0.1:18781 -> php-fpm 127.0.0.1:18791
GET http://127.0.0.1:18780/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126202,"port":18780}  [HTTP 200]
GET http://127.0.0.1:18781/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126516,"port":18781}  [HTTP 200]
```

As duas cópias responderam nas portas 18780 e 18781. A diferença entre as configurações são só as portas e os nomes dos arquivos de log e de pid:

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

Funciona, mas cada cópia precisa do seu próprio conjunto de arquivos fora do app. Com dez cópias, são dez conjuntos para manter corretos.

### A pasta muda de lugar

O teste seguinte moveu a pasta do app para outro nome, sem mudar mais nada:

```text
-- right after the move, php-fpm still answers from its opcode cache (opcache.revalidate_freq=2):
GET http://127.0.0.1:18780/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126203,"port":18780}  [HTTP 200]
-- 3 seconds later:
GET http://127.0.0.1:18780/                    [HTTP 500]
```

Por alguns segundos, o php-fpm ainda respondeu, porque ele guarda o código compilado na memória e só confere o arquivo de novo a cada 2 segundos. Depois a resposta virou um erro: o nginx ainda apontava para a pasta antiga. A correção foi editar o `root` na configuração do nginx e recarregar o nginx:

```text
root /workspace/labs/twelve-factor-port-binding/app-v2;
GET http://127.0.0.1:18780/                  {"app":"shop","runtime":"php-fpm behind nginx","pid":126203,"port":18780}  [HTTP 200]
```

De novo, a correção ficou fora do app.

## Autossuficiente: o app escuta na própria porta

Depois o teste rodou o mesmo código como um app autossuficiente. O script de início é curto:

```php
<?php
// A porta vem da variável de ambiente PORT.
$port = getenv('PORT');
if ($port === false || $port === '') {
    fwrite(STDERR, "PORT is not set\n");
    exit(1);
}
pcntl_exec(PHP_BINARY, ['-S', "127.0.0.1:$port", '-t', __DIR__, __DIR__ . '/index.php']);
```

A porta é configuração, e vem do ambiente, como pede o [fator III](/pt-br/posts/twelve-factor-config/). O teste iniciou duas cópias do mesmo código, mudando só o `PORT`:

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

Duas cópias, duas portas, **nenhum arquivo de configuração fora do app**. A única diferença é uma variável de ambiente.

O app também se recusa a iniciar quando a porta está faltando ou é inválida, em vez de adivinhar:

```text
PORT is not set
exit code 1
PORT is not a valid port: abc
exit code 1
```

E quando a pasta mudou de lugar, nada precisou ser editado:

```text
moved app/ to app-v2/, started with PORT=18703, no config edited
GET http://127.0.0.1:18703/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126643,"port":18703}  [HTTP 200]
```

![Diagrama: um cliente manda pedidos HTTP para duas cópias do mesmo app. A cópia a escuta em PORT 18701 e a cópia b escuta em PORT 18702. Uma caixa à direita diz mesmo código, mesmo comando de início, só o PORT muda](/images/posts/twelve-factor-port-binding/self-contained-pt.svg)

## Um proxy na frente

Escutar numa porta não significa que todo app fica exposto direto na internet. Em produção, uma camada de roteamento costuma ficar na frente, como diz o texto original. A diferença é que essa camada só repassa HTTP para uma porta. Ela não precisa saber onde está o código nem qual script rodar.

O teste colocou um proxy minúsculo, escrito em PHP puro, na frente das duas cópias autossuficientes. Ele manda cada pedido para a próxima cópia, em round robin:

```text
started proxy on 127.0.0.1:18700 -> 127.0.0.1:18701,127.0.0.1:18702
GET http://127.0.0.1:18700/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126655,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18700/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126672,"port":18702}  [HTTP 200]
GET http://127.0.0.1:18700/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126655,"port":18701}  [HTTP 200]
GET http://127.0.0.1:18700/                  {"app":"shop","runtime":"self-contained (cli-server)","pid":126672,"port":18702}  [HTTP 200]
```

As respostas se alternam entre a cópia na porta 18701 e a cópia na porta 18702. O cliente só conhece a porta 18700.

## Um app como serviço de apoio de outro

O último teste usou a rota `/checkout`. O app de checkout precisa de um preço, e pede ao serviço de preços por HTTP. O endereço do serviço de preços vem de `PRICE_SERVICE_URL`:

```text
started self-contained app price with PORT=18705 (pid 126699)
started self-contained app checkout with PORT=18706 (pid 126708)
GET http://127.0.0.1:18706/checkout?amount=200 {"price_service":"http://127.0.0.1:18705","with_tax":220,"shipping":15,"total":235}  [HTTP 200]
-- the price service moves to another port; only the URL changes
GET http://127.0.0.1:18706/checkout?amount=200 {"error":"price service unavailable","price_service":"http://127.0.0.1:18705"}  [HTTP 502]
GET http://127.0.0.1:18706/checkout?amount=200 {"price_service":"http://127.0.0.1:18707","with_tax":220,"shipping":15,"total":235}  [HTTP 200]
```

O serviço de preços mudou da porta 18705 para a porta 18707. Enquanto o app de checkout ainda tinha a URL antiga, ele respondeu 502. Depois de mudar só o `PRICE_SERVICE_URL`, voltou a funcionar. O serviço de preços é um serviço de apoio, anexado por uma URL, exatamente como os bancos de dados do fator IV.

![Diagrama: um cliente manda um pedido ao app de checkout na PORT 18706. O app de checkout chama o serviço de preços na PORT 18705 por HTTP, usando a URL em PRICE_SERVICE_URL](/images/posts/twelve-factor-port-binding/backing-service-pt.svg)

## Resumo do laboratório

| Pergunta | nginx + php-fpm | Autossuficiente |
| --- | --- | --- |
| Quem escuta HTTP? | nginx | o app |
| Onde a porta está escrita? | na configuração do nginx, fora do app | na variável de ambiente `PORT` |
| Segunda cópia na mesma máquina | nova configuração do nginx e novo pool do php-fpm | mesmo comando, outro `PORT` |
| Arquivos de configuração fora do app, por cópia | 2 | 0 |
| A pasta do app muda de lugar | editar o `root` no nginx e recarregar (depois de uns 2 segundos, HTTP 500) | nada para editar, HTTP 200 |

O teste também mediu o tempo entre o comando de início e o primeiro HTTP 200, cinco vezes cada. nginx mais php-fpm levou uns 134 ms, e o app autossuficiente uns 119 ms. Os dois iniciam rápido. A diferença entre os dois modelos não é velocidade, é onde a configuração mora.

## Onde isso vive nas ferramentas de verdade

- O [servidor web embutido do PHP](https://www.php.net/manual/en/features.commandline.webserver.php) escuta num host e numa porta informados na linha de comando. Ele é feito para desenvolvimento local.
- O [FrankenPHP](https://frankenphp.dev/) e o [RoadRunner](https://roadrunner.dev/) são servidores de aplicação para PHP. O app roda junto com o seu servidor, e o servidor escuta numa porta.
- O [Hyperf](https://hyperf.wiki/) inicia o seu próprio servidor HTTP com `php bin/hyperf.php start`, e a porta é definida na configuração do servidor, que pode ler o ambiente.
- Containers seguem a mesma ideia. Uma imagem [Docker](https://www.docker.com/) declara a porta em que o app escuta, e a plataforma faz o mapeamento. No [Kubernetes](https://kubernetes.io/) (um sistema que roda containers em muitas máquinas), um container lista as suas portas, e um Service envia tráfego para elas.

## Cuidados

- **Autossuficiente não quer dizer exposto.** Um app em produção normalmente fica atrás de uma camada de roteamento ou de um balanceador que cuida do TLS (a criptografia do HTTPS), dos endereços públicos e do roteamento. O fator é sobre o app conseguir escutar por conta própria, não sobre remover tudo o que fica na frente dele.
- **O servidor embutido é para desenvolvimento.** Ele atende um pedido por vez por processo e não foi feito para tráfego de produção. Para produção, use um servidor feito para isso.
- **nginx na frente do php-fpm não está errado por si só.** Muitos sistemas em produção usam isso bem. O custo aparece quando a configuração do servidor web vira parte de como o app é publicado, copiado e movido.
- **O laboratório é pequeno.** Ele rodou numa máquina, com um app e um proxy simples. Não testou TLS, roteamento público nem várias máquinas.

## Como saber se o seu projeto segue o fator VII

Algumas perguntas rápidas:

- O app consegue iniciar e responder pedidos HTTP com um único comando, sem um servidor web configurado fora dele?
- Onde a porta está escrita? No ambiente do app, ou num arquivo de configuração do servidor?
- Para rodar uma segunda cópia na mesma máquina, você só muda uma porta, ou copia e edita arquivos de configuração do servidor?
- Se a pasta do app mudar de lugar, algo fora do app precisa mudar?
- Quando um app chama outro, ele usa uma URL vinda da sua configuração?

Se algumas respostas forem "não", isso é comum em projetos PHP com muita história. Um bom primeiro passo é fazer o app rodar com um comando e uma variável `PORT`, mesmo que a produção ainda use nginx na frente.

## Próximo artigo

O próximo artigo da série trata do fator VIII, **concorrência**: como o app escala rodando mais processos, e como tipos diferentes de trabalho podem rodar em tipos diferentes de processo.

## Glossário

- **Porta:** uma porta numerada numa máquina onde um programa espera pedidos pela rede.
- **Bind:** tomar uma porta, para que o programa receba o que chega ali.
- **Vínculo de porta (port binding):** o próprio app escuta numa porta e exporta HTTP como um serviço.
- **Servidor web:** um programa que recebe pedidos HTTP, como o nginx.
- **php-fpm:** um conjunto de processos PHP que executam código para um servidor web, usando FastCGI.
- **FastCGI:** o protocolo entre um servidor web e o php-fpm. Não é HTTP.
- **Autossuficiente:** leva consigo tudo o que precisa para fazer o seu trabalho.
- **Camada de roteamento:** um componente na frente do app que envia os pedidos públicos para a porta certa.
- **Variável de ambiente:** um valor dado a um processo quando ele inicia, como `PORT`.
- **Cache de opcode:** um cache em memória do código PHP compilado. Ele pode continuar respondendo por um curto tempo depois que um arquivo muda ou some.
- **Serviço de apoio:** um serviço que o app usa pela rede, como um banco de dados ou outro app.

## Fontes

- [The Twelve-Factor App: VII. Port binding](https://12factor.net/port-binding)
- [The Twelve-Factor App: III. Config](https://12factor.net/config)
- [The Twelve-Factor App: IV. Backing services](https://12factor.net/backing-services)
- [nginx](https://nginx.org/)
- [PHP: FastCGI Process Manager (FPM)](https://www.php.net/manual/en/install.fpm.php)
- [PHP: servidor web embutido](https://www.php.net/manual/en/features.commandline.webserver.php)
- [PHP: configuração do OPcache](https://www.php.net/manual/en/opcache.configuration.php)
- [FrankenPHP: documentação](https://frankenphp.dev/docs/)
- [RoadRunner: documentação](https://docs.roadrunner.dev/)
- [Hyperf: documentação](https://hyperf.wiki/)
- [Apache Tomcat](https://tomcat.apache.org/)
- [Docker: rede de containers](https://docs.docker.com/engine/network/)
- [Kubernetes: Service](https://kubernetes.io/docs/concepts/services-networking/service/)
