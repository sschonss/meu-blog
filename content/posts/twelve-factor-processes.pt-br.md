---
title: '12 fatores: processos que não guardam nada'
date: 2027-01-04
description: 'Fator VI da série Doze fatores na prática: por que um app deve rodar como processos sem estado, o que quebra quando sessões ou arquivos ficam na memória ou no disco local, e por que sessões grudadas só escondem o problema, em PHP puro.'
translationKey: twelve-factor-processes
series: ['Doze fatores na prática']
series_weight: 6
tags: ['Arquitetura', 'PHP']
---

Uma cliente entra numa pequena loja online. O clique seguinte mostra a tela de login de novo. Mais um clique, e a cliente está logada. Depois não está mais logada. Depois está logada de novo. Nada caiu, nenhuma mensagem de erro, e a senha estava certa todas as vezes. O app só parece esquecer, e depois lembrar, quem é a cliente.

Esse tipo de bug confunde porque depende de *qual cópia* do app respondeu. Enquanto o app roda como um único processo, tudo funciona. No dia em que o app passa a ter dois processos, ou vai para uma plataforma que inicia e para cópias o tempo todo, a suposição escondida quebra: o app estava guardando os dados da cliente dentro dele mesmo.

Este é o sexto artigo da série **Doze fatores na prática**. O [primeiro](/pt-br/posts/twelve-factor-codebase/) tratou do fator I, base de código. O [segundo](/pt-br/posts/twelve-factor-dependencies/) tratou do fator II, dependências. O [terceiro](/pt-br/posts/twelve-factor-config/) tratou do fator III, configuração. O [quarto](/pt-br/posts/twelve-factor-backing-services/) tratou do fator IV, serviços de apoio. O [quinto](/pt-br/posts/twelve-factor-build-release-run/) tratou do fator V, build, release, run. Agora é a vez do fator VI, **processos**: por que o app deve rodar como um ou mais processos que não guardam nada, e onde os dados devem morar no lugar disso.

## Antes de começar: seis palavras

- **Processo:** uma cópia do programa em execução. Se o mesmo app é iniciado três vezes, existem três processos. Cada um tem a sua própria memória.
- **Sem estado (stateless):** não guarda nada que o próximo pedido vá precisar. Cada pedido leva, ou consegue encontrar, tudo o que é preciso para respondê-lo.
- **Sessão:** os dados que dizem "este navegador está logado como esta cliente", guardados entre um clique e o próximo. O navegador guarda só um pequeno ID, num *cookie*.
- **Balanceador de carga:** a peça na frente dos processos que recebe cada pedido e escolhe qual processo vai respondê-lo.
- **Round robin:** o jeito mais simples de escolher: um pedido para o primeiro processo, o próximo para o segundo, depois de volta ao primeiro, e assim por diante.
- **Sessão grudada (sticky session):** uma configuração do balanceador que sempre manda o mesmo navegador para o mesmo processo.

## O que o fator VI diz

O texto original diz que o app é executado como **um ou mais processos**. Um app simples na máquina de quem desenvolve pode ser um processo só. Em produção, um deploy costuma ter muitos processos, numa máquina ou espalhados por várias.

A regra principal é que esses processos **não têm estado e não compartilham nada**. Qualquer dado que precise persistir deve ser guardado num **serviço de apoio com estado**, normalmente um banco de dados. É a mesma ideia do [fator IV](/pt-br/posts/twelve-factor-backing-services/): as coisas de que o app depende são recursos anexados, acessados pela rede.

O texto original é claro sobre os dois lugares onde o estado costuma se esconder:

- A **memória e o disco local** de um processo nunca devem ser usados para guardar dados que um pedido futuro possa precisar. Com muitos processos de cada tipo rodando, não há chance de um pedido futuro ser atendido pelo mesmo processo.
- Eles ainda podem ser usados como um **cache breve, de uma única transação**. Por exemplo, baixar um arquivo grande, trabalhar nele e guardar o resultado no serviço de apoio. O app nunca deve supor que algo guardado em cache na memória ou no disco vai estar lá para um pedido futuro, porque muitos tipos de reinício (um deploy, uma mudança de configuração, uma mudança de máquina) limpam o estado local.

Ele também fala das **sessões grudadas**, em que o balanceador manda todos os pedidos de uma pessoa para o mesmo processo. O texto chama isso de violação do fator e desencoraja fortemente: o estado da sessão é um bom candidato para um armazenamento que oferece expiração por tempo, como o Memcached ou o Redis.

Uma analogia ajuda. Pense num banco com vários caixas. Se cada caixa anota o saldo da cliente num bloquinho que só aquele caixa consegue ler, o saldo só está certo quando a cliente por acaso volta ao mesmo caixa. Se todos os caixas leem e escrevem no mesmo livro central, não importa qual caixa está livre. Os caixas podem ir para casa, novos caixas podem chegar, e o saldo continua lá.

![Diagrama: um navegador manda pedidos a um balanceador que usa round robin. O pedido de login vai para o processo a, que salva a sessão na própria memória e responde logado. O clique seguinte vai para o processo b, cuja memória está vazia, e ele responde não logado com status 401](/images/posts/twelve-factor-processes/stateful-pt.svg)

## Onde o estado se esconde em PHP

Quem programa em PHP encontra esse fator mais vezes do que imagina, porque os jeitos comuns de guardar estado são exatamente os que o fator alerta.

**Sessões em arquivos.** Por padrão, as sessões do PHP são guardadas como arquivos no disco local do servidor. Com um servidor, isso funciona. Com dois servidores atrás de um balanceador, cada servidor tem a sua pasta, e o login existe só em um deles.

**Uploads no disco local.** Um formulário salva o recibo enviado numa pasta como `storage/uploads`. O pedido seguinte pede o recibo e pode cair em outro servidor, onde a pasta não o tem.

**Memória em workers de longa duração.** No PHP clássico, cada pedido começa do zero, então uma variável não sobrevive de um pedido para o próximo. Com workers de longa duração, como o [Hyperf](https://hyperf.wiki/) (um framework PHP feito para serviços que ficam na memória), o [Swoole](https://www.swoole.com/) ou o Laravel Octane, o processo continua vivo, e uma variável ou uma propriedade estática *sobrevive* entre pedidos. Isso é ótimo para a velocidade, e também é um lugar novo onde o estado pode se esconder sem ninguém perceber.

O laboratório deste artigo testou cada uma dessas situações. Antes dos resultados, vamos ao laboratório.

## O laboratório: um app pequeno, vários processos

O laboratório tem um app web pequeno em PHP puro. Sem framework e sem Laravel. O app consegue:

- fazer o login de uma cliente (`POST /login`), o que cria uma sessão e manda o ID da sessão num cookie;
- dizer se a cliente está logada (`GET /me`);
- salvar e listar notas da cliente logada (`/notes`);
- salvar e ler um recibo enviado (`/receipt`).

Toda resposta diz qual processo a atendeu, no campo `served_by`.

Cada processo do app é um pequeno servidor de longa duração, também escrito em PHP puro, para que a memória sobreviva entre pedidos, como num worker do Hyperf ou do Swoole. Na frente dos processos há um balanceador minúsculo, escrito em PHP puro também, que distribui os pedidos em round robin. Uma variável de ambiente, `STATE_STORE`, escolhe onde ficam as sessões, as notas e os recibos:

```text
STATE_STORE=memory   um array na memória deste processo
STATE_STORE=disk     arquivos na pasta própria deste processo
STATE_STORE=redis    Redis, um serviço de apoio compartilhado por todos os processos
```

O [Redis](https://redis.io/) é um armazenamento de dados em memória, muito usado para sessões e caches. Aqui ele representa "o lugar compartilhado fora dos processos". O laboratório rodou numa única máquina, com as portas no endereço de loopback. Para imitar máquinas separadas, cada processo ganhou a **sua própria** pasta em disco.

## Um processo: tudo funciona

O primeiro teste rodou um único processo, com o estado na memória dele:

```text
POST /login                  {"served_by":"a","login":"ok"}  [HTTP 200]
POST /notes                  {"served_by":"a","notes":["buy coffee"]}  [HTTP 200]
POST /notes                  {"served_by":"a","notes":["buy coffee","call the bank"]}  [HTTP 200]
POST /receipt?name=receipt-42.txt {"served_by":"a","saved":"receipt-42.txt"}  [HTTP 201]
GET /me                      {"served_by":"a","logged_in":true,"user":"customer","notes":2}  [HTTP 200]
GET /receipt?name=receipt-42.txt {"served_by":"a","receipt":"receipt-42.txt","content":"total 42.00"}  [HTTP 200]
```

A cliente fez login, salvou duas notas e um recibo, e encontrou tudo de novo. Essa é a armadilha: na máquina de quem desenvolve, com um processo, guardar o estado dentro do processo parece perfeitamente normal.

## Dois processos: o app esquece metade das vezes

Depois o teste iniciou um segundo processo e colocou o balanceador na frente, ainda com o estado na memória:

```text
POST /login                  {"served_by":"b","login":"ok"}  [HTTP 200]
POST /notes                  {"served_by":"a","error":"not logged in"}  [HTTP 401]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":0}  [HTTP 200]
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":0}  [HTTP 200]
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
10 of 20 requests found the login
```

O login foi salvo no processo `b`. O pedido seguinte, a primeira nota, foi para o processo `a`, que nunca tinha visto essa sessão, e respondeu "não logado". Depois disso, as respostas se alternam: logado, não logado, logado, não logado. De 20 pedidos com o mesmo cookie, **10 encontraram o login e 10 não**. É o bug da abertura do artigo.

O mesmo teste com o estado no disco local deu o mesmo resultado:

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

A lista de arquivos mostra o problema com clareza. O arquivo da sessão está na pasta de `b`, e o recibo está na pasta de `a`. Cada um existe em um lugar só.

### A exceção: um disco compartilhado

O disco local nem sempre está errado. Se todos os processos rodam na mesma máquina e usam a mesma pasta, eles veem os mesmos arquivos. O teste apontou os dois processos para uma pasta compartilhada:

```text
POST /login                  {"served_by":"b","login":"ok"}  [HTTP 200]
POST /receipt?name=receipt-42.txt {"served_by":"a","saved":"receipt-42.txt"}  [HTTP 201]
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":0}  [HTTP 200]
GET /receipt?name=receipt-42.txt {"served_by":"a","receipt":"receipt-42.txt","content":"total 42.00"}  [HTTP 200]
...
20 of 20 requests found the login
```

Todos os 20 pedidos encontraram o login. É por isso que sessões em arquivo funcionam por anos num único servidor. Mas agora o app depende de algo que ele não controla: que todos os processos compartilhem o mesmo disco. No dia em que o app rodar em dois servidores, ou numa plataforma que dá a cada cópia o seu próprio disco temporário, o resultado volta para 10 de 20.

## Sessões grudadas: escondendo o problema

Uma correção comum é ligar as sessões grudadas no balanceador. O balanceador dá a cada navegador um cookie que diz qual processo o atendeu, e manda esse navegador de volta para o mesmo processo todas as vezes. O teste ligou isso, com o estado no disco local de cada processo:

```text
POST /login                  {"served_by":"b","login":"ok"}  [HTTP 200]
POST /notes                  {"served_by":"b","notes":["buy coffee"]}  [HTTP 200]
proxy pinned this browser to 127.0.0.1:18602
GET /me                      {"served_by":"b","logged_in":true,"user":"customer","notes":1}  [HTTP 200]
...
20 of 20 requests found the login
```

Funciona: 20 de 20. A cliente sempre fala com `b`, e `b` tem a sessão. Depois o teste reiniciou o processo grudado:

```text
-- now the pinned process (b) is killed (SIGKILL) and started again
killed b with SIGKILL (pid 3971393)
started b on port 18602 (store: disk, pid 3971501)
   (the local disk of the process survived the restart)
20 of 20 requests found the login
```

Ainda 20 de 20, porque a sessão estava no disco, e o disco sobreviveu ao reinício. Depois o processo grudado sumiu de vez, como acontece num deploy, quando o app diminui o número de cópias, ou quando uma cópia vai para outra máquina com um disco novo:

```text
-- now the pinned process (b) goes away for good (deploy, scale down, new machine)
killed b with SIGKILL (pid 3971501)
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
...
0 of 20 requests found the login
```

O balanceador moveu o navegador para `a`, e `a` não tem a sessão. **0 de 20.** As sessões grudadas não resolveram o problema. Elas o adiaram para o pior momento: um deploy, quando muitas pessoas são movidas de uma vez.

![Diagrama: à esquerda, um navegador grudado no processo b continua logado porque a sessão está no disco local de b. À direita, o processo b sumiu, o navegador foi movido para o processo a, cujo disco local está vazio, e a resposta é não logado com status 401](/images/posts/twelve-factor-processes/sticky-pt.svg)

## A correção: levar o estado para um serviço de apoio

A correção é a que o fator descreve. Os processos param de guardar os dados, e um serviço de apoio guarda para todos eles. O teste mudou `STATE_STORE` para `redis` e voltou ao round robin simples, sem sessões grudadas:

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

Agora as respostas se alternam entre `a` e `b`, e as duas dizem "logado", com as duas notas. **20 de 20.** O recibo salvo por `a` foi lido por `b`. As últimas linhas mostram onde os dados moram agora: no Redis, não em nenhum processo.

A mudança no código é pequena. Cada pedido lê a sessão do Redis no começo e a grava de volta no fim, se ela mudou:

```php
<?php
// Antes: a sessão mora neste processo.
$session = $memoryOfThisProcess[$sid] ?? null;

// Depois: a sessão mora num serviço de apoio que todos os processos alcançam.
$json = redisCommand(['GET', "session:$sid"]);
$session = $json === null ? null : json_decode($json, true);
```

![Diagrama: um navegador manda pedidos a um balanceador que usa round robin, que os envia aos processos a, b e c. Os três processos leem e escrevem no mesmo serviço de apoio, o Redis, que guarda as sessões, notas e recibos de todas as pessoas](/images/posts/twelve-factor-processes/shared-pt.svg)

## Matando e reiniciando processos

Processos sem estado têm um segundo benefício: eles podem ir e vir. O teste iniciou três processos com Redis e depois matou um deles sem aviso:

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

Com `b` morto, o balanceador o pulou e mandou os pedidos para `a` e `c`, e todos encontraram o login. O novo `b`, iniciado vazio, também o encontrou na hora. Depois de reiniciar os três processos, o resultado continuou 9 de 9, e a nota continuava lá.

Para comparar, o teste reiniciou um único processo que guardava a sessão na memória:

```text
POST /login                  {"served_by":"a","login":"ok"}  [HTTP 200]
GET /me                      {"served_by":"a","logged_in":true,"user":"customer","notes":0}  [HTTP 200]
-- restart the only process (a deploy, a crash, a reboot)
GET /me                      {"served_by":"a","logged_in":false}  [HTTP 401]
```

Mesmo com um processo só, o estado na memória se perde a cada reinício. Um deploy faz todo mundo sair da conta.

| Configuração | Onde o estado mora | Pedidos que encontraram o login |
| --- | --- | --- |
| 1 processo | memória do processo | todos, até o processo reiniciar |
| 2 processos, round robin | memória de cada processo | 10 de 20 |
| 2 processos, round robin | disco local de cada processo | 10 de 20 |
| 2 processos, round robin | uma pasta de disco compartilhada | 20 de 20 |
| 2 processos, sessões grudadas | disco local de cada processo | 20 de 20, depois 0 de 20 quando o processo grudado sumiu |
| 2 processos, round robin | Redis | 20 de 20 |
| 3 processos, round robin, um morto, todos reiniciados | Redis | 9 de 9 |

## Onde isso vive nas ferramentas de verdade

- No PHP, o armazenamento das sessões pode ser trocado com [`session.save_handler`](https://www.php.net/manual/en/session.configuration.php#ini.session.save-handler). Com o handler `redis`, ou com um handler de banco de dados, as sessões deixam de morar em arquivos locais.
- Hyperf e Swoole mantêm os workers vivos, então é tentador guardar dados na memória entre pedidos. A documentação e o ecossistema deles apontam para pools de conexão e armazenamentos externos, como o Redis, para tudo o que é compartilhado.
- Plataformas que rodam containers os tratam como descartáveis. O [Kubernetes](https://kubernetes.io/) (um sistema que roda containers em muitas máquinas) pode parar e mover containers a qualquer momento, e o disco local de um container se perde, a menos que um volume esteja anexado.
- Para arquivos enviados, o serviço de apoio comum é o armazenamento de objetos, como o [Amazon S3](https://aws.amazon.com/s3/). O [quinto artigo](/pt-br/posts/twelve-factor-build-release-run/) já falou disso: arquivos enviados pelas pessoas não pertencem à release, e também não pertencem ao disco local de um processo.

## Cuidados

- **Um serviço de apoio também pode falhar.** Tirar o estado dos processos adiciona uma dependência pela rede. Ela deve ser monitorada, e pode ser redundante. O benefício é que existe um lugar para proteger, em vez de muitos.
- **Cache é permitido, confiança não.** Um processo pode guardar uma cópia de alguns dados na memória para ir mais rápido. Ele precisa funcionar corretamente se essa cópia sumir, e ela não pode ser a única cópia.
- **Vazamentos de memória pesam mais em workers de longa duração.** Um worker que continua vivo guarda tudo o que alocou. Um vazamento pequeno, que não importava no PHP clássico, cresce ao longo de horas.
- **O laboratório é pequeno.** Ele rodou numa máquina, com um proxy simples e um único Redis sem persistência. Sistemas reais adicionam tempo de expiração, replicação e segurança ao armazenamento de sessões.

## Como saber se o seu projeto segue o fator VI

Algumas perguntas rápidas:

- Se o app roda como dois processos ou em dois servidores, a pessoa continua logada a cada clique?
- Onde as sessões ficam guardadas? Em arquivos locais, na memória ou num armazenamento compartilhado?
- Para onde vão os arquivos enviados? Outro servidor, ou uma cópia nova depois de um deploy, consegue lê-los?
- O balanceador usa sessões grudadas? Se sim, o que acontece com essas pessoas durante um deploy?
- Algum worker de longa duração guarda, numa variável ou propriedade estática, dados que um pedido posterior precisa?
- Depois de um deploy ou de um reinício, as pessoas continuam logadas, e os arquivos delas continuam lá?

Se algumas respostas forem "não", um bom primeiro passo é levar as sessões para o Redis ou para o banco de dados. Normalmente é uma mudança de configuração, e ela remove o sintoma mais visível.

## Próximo artigo

O próximo artigo da série trata do fator VII, **vínculo de porta (port binding)**: por que o app deve escutar pedidos por conta própria, numa porta, em vez de depender de um servidor web injetado nele.

## Glossário

- **Processo:** uma cópia de um programa em execução, com a sua própria memória.
- **Sem estado:** não guarda nada que um pedido futuro vá precisar.
- **Não compartilhar nada:** os processos não compartilham memória nem disco local entre si.
- **Sessão:** dados guardados entre os pedidos do mesmo navegador, como o login. O navegador guarda só um ID, num cookie.
- **Cookie:** um pequeno dado que o navegador guarda e reenvia a cada pedido ao mesmo site.
- **Balanceador de carga:** recebe os pedidos e escolhe qual processo responde cada um.
- **Round robin:** manda cada pedido para o próximo processo, em ciclo.
- **Sessão grudada:** manda todos os pedidos do mesmo navegador para o mesmo processo.
- **Serviço de apoio:** um serviço que o app usa pela rede, como um banco de dados, o Redis ou um armazenamento de objetos.
- **Worker de longa duração:** um processo que continua vivo e atende muitos pedidos, mantendo a memória entre eles.
- **SIGKILL:** um sinal que para um processo imediatamente, sem dar tempo de salvar nada.

## Fontes

- [The Twelve-Factor App: VI. Processes](https://12factor.net/processes)
- [The Twelve-Factor App: IV. Backing services](https://12factor.net/backing-services)
- [PHP: configuração de sessões](https://www.php.net/manual/en/session.configuration.php)
- [PHP: sessões, handlers de armazenamento personalizados](https://www.php.net/manual/en/session.customhandler.php)
- [Redis: documentação](https://redis.io/docs/latest/)
- [Memcached: documentação](https://docs.memcached.org/)
- [Hyperf: documentação](https://hyperf.wiki/)
- [Swoole](https://www.swoole.com/)
- [Kubernetes: Pods](https://kubernetes.io/docs/concepts/workloads/pods/)
- [Amazon S3](https://aws.amazon.com/s3/)
