<!--
---
title: "Wiki for Kaneo"
description: "Пишите вместе, связывайте страницы с задачами и обсуждайте правки в Вики."
status: PREVIEW
version: "0.5.0"
date: "2026-12-14"
reason: "Добавить промо на русском языке, галерею примеров и указатель инструментов."
tags: [wiki, plugins]
---
-->

<!-- markdownlint-disable-next-line MD041 -->
<p align="center">
  <a href="README.md"><img src="docs/assets/readme/badges/en.svg"
    alt="English"></a><a href="README.ru.md"><img src="docs/assets/readme/badges/ru-current.svg"
    alt="Русский"></a>
</p>

# <picture><img src="docs/assets/readme/badges/book.svg" width="30" alt=""></picture> Wiki for Kaneo

От первой заметки до общей базы знаний. Пишите вместе и обсуждайте правки.

[![Экспериментальная версия](docs/assets/readme/badges/preview-ru.svg)][compatibility]
[![Plugin API v1](docs/assets/readme/badges/api.svg)](docs/decisions/host-integration.md)
[![Лицензия MIT](docs/assets/readme/badges/license-ru.svg)](LICENSE)

[Демо](#вики-в-действии) · [Как использовать](#как-использовать-вики) ·
[Быстрый старт](#быстрый-старт) · [Как устроено](#как-устроена-вики) ·
[Идеи](#идеи-для-развития-вики) · [Участие](#помогите-улучшить-вики)

![Вики в Kaneo с открытым руководством по релизу в дереве страниц](docs/assets/readme/ru/cover.webp)

> [!WARNING]
> **Экспериментальная версия · Вики не запустится на [Kaneo v2.52.0][release].**
> В этом релизе нет Plugin Host — компонента, который загружает внешние плагины.
> Вики проверена на сборке из [коммита Kaneo 91e5d74f][host].
>
> В рабочей среде вы используете Вики на свой риск. Плагин поставляется без гарантий.
> Перед миграцией проверьте установку и восстановление из резервной копии на отдельном стенде.
> [Требования и риски](docs/operations/compatibility.md) · [Лицензия MIT](LICENSE)

## Вики в действии

Как команда готовит релиз — от первого пункта в чек-листе до проверки даты в
инструкции.

<a href="docs/assets/readme/ru/promo.mp4?raw=true">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/ru/demo-still.webp">
  <source media="(max-width: 540px)" srcset="docs/assets/readme/ru/demo-small.webp">
  <img src="docs/assets/readme/ru/demo.webp"
    alt="Смотреть промо. Участник команды добавляет задачу DOC-24 в чек-лист релиза.">
</picture>
</a>

[Смотреть промо целиком · 38 с](docs/assets/readme/ru/promo.mp4?raw=true) ·
[Стоп-кадр](docs/assets/readme/ru/demo-still.webp)

## Как использовать Вики

<table>
<tr>
<td width="50%" valign="top">

![Заметка с панелью форматирования](docs/assets/readme/ru/use-1.webp)

**[Личные заметки&#8239;↗](docs/user/editor.md#write-and-arrange-blocks)**

Запишите идею, выделите главное и добавьте чек-лист. Подробности можно свернуть до
следующего раза.

</td>
<td width="50%" valign="top">

![Два автора редактируют протокол](docs/assets/readme/ru/use-3.webp)

**[Протоколы встреч&#8239;↗](docs/user/editor.md#live-editing-and-recovery)**

Ведите записи вдвоём. Отметьте ответ&shy;ственных через `@` и прикрепите задачи к решениям.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![Страница поддержки и её вложения](docs/assets/readme/ru/use-2.webp)

**[База знаний&#8239;↗](docs/user/editor.md#navigation-and-links)**

Разложите инструкции по разделам. Поиск по дереву найдёт страницу, а оглавление
приведёт к нужному ответу.

</td>
<td width="50%" valign="top">

![Чек-лист первой недели и карточка наставника](docs/assets/readme/ru/use-6.webp)

**[Адаптация новичков&#8239;↗](docs/user/editor.md#references-and-media)**

Соберите план первой недели из вложенных уроков. Рядом с заданиями оставьте карточку
наставника.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![Задача DOC-24 в работе, выполнено три пункта из пяти](docs/assets/readme/ru/use-5.webp)

**[Разработка продукта&#8239;↗](docs/user/editor.md#card-display)**

Поместите задачи рядом с требова&shy;ниями. Выберите, что видеть на карточке и в каком
порядке — статус, сроки, исполнителя или метки.

</td>
<td width="50%" valign="top">

![Команды в руководстве с историей правок](docs/assets/readme/ru/use-4.webp)

**[Техни&shy;ческая докумен&shy;тация&#8239;↗](docs/user/editor.md#markdown-source)**

Пишите в Markdown или собирайте страницу из блоков. Добавляйте код с подсветкой,
формулы и таблицы.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![Принятие предложения изменить дату](docs/assets/readme/ru/use-7.webp)

**[Рецензи&shy;рование&#8239;↗](docs/user/editor.md#comments-and-suggestions)**

Предложите замену и обсудите её с автором. Читатели увидят правку после принятия.
Сравнить версии можно в истории.

</td>
<td width="50%" valign="top">

![Вложения руководства по релизу и экспорт в ZIP](docs/assets/readme/ru/highlight-8.webp)

**[Передача мате&shy;риалов&#8239;↗](docs/user/editor.md#navigation-and-links)**

Передайте команде статью вместе с вложениями и ссылками. Вики соберёт Markdown и файлы
в один ZIP.

</td>
</tr>
</table>

<details>
<summary>Описание всех инструментов</summary>

[Дерево страниц](docs/user/editor.md#navigation-and-links) ·
[Редактор](docs/user/editor.md#write-and-arrange-blocks) ·
[Вложения и упоминания](docs/user/editor.md#references-and-media) ·
[Вид карточек](docs/user/editor.md#card-display) ·
[Совместная работа](docs/user/editor.md#live-editing-and-recovery) ·
[Markdown](docs/user/editor.md#markdown-source) ·
[Комментарии и предложения](docs/user/editor.md#comments-and-suggestions) ·
[История и восстановление](docs/user/editor.md#history-and-restore)

</details>

## Быстрый старт

- **Авторам.** Откройте Вики в Kaneo, выберите проект и
  [создайте страницу](docs/user/editor.md#write-and-arrange-blocks).
- **Администраторам.** Перед установкой и миграцией проверьте
  [совместимость версий](docs/operations/compatibility.md)
  и [требования к серверу](docs/operations/installation.md).
- **Разработчикам.** Подготовьте [локальную копию репозитория](docs/development/setup.md#build).
  Выполните `make install`, чтобы установить зависимости, и `make check` для проверки проекта.

## Как устроена Вики

Блочный редактор работает на Tiptap 3. Yjs синхронизирует изменения по защищённым
HTTP-маршрутам внутри Kaneo. Плагин работает в процессе Kaneo со своей базой
PostgreSQL. Для вложений и экспорта в ZIP подключается S3-совместимое хранилище.
[Как Вики интегрируется с Kaneo](docs/decisions/host-integration.md)

[Язык интерфейса](docs/user/editor.md#interface-language) зависит от личных
настроек каждого участника в Kaneo. Доступны русский и английский.

## Идеи для развития Вики

**Идеи для обсуждения.** Этих функций пока нет в плагине.
Нам интересно, какие из них пригодились бы вам.

### От черновика до публикации

Представьте, что вы перетаскиваете инструкцию в колонку «На ревью», и правило
автоматически уведомляет редактора. Можно подключить ИИ, чтобы он подготовил сводку
правок. Пока идёт проверка, читатели видят последнюю опубликованную версию.

![Идея доски страниц с автоматической сводкой правок](docs/assets/readme/ru/future-1.webp)

Для согласования с заказчиком можно было бы открыть временный доступ к одной
версии, оставив внутренние заметки и задачи закрытыми.

### Документация для каждой ветки Git

Идея в том, чтобы собирать документацию из файлов репозитория отдельно от базы
знаний команды. Вы выбираете ветку или коммит, открываете инструкцию для нужного
релиза и предлагаете правки в Вики. После ревью их можно отправить в репозиторий
через pull request.

![Идея переключения веток Git и создания pull request](docs/assets/readme/ru/future-2.webp)

### От обсуждения к задаче

*Идея для обсуждения. Инструменты ИИ пока недоступны.*

На встрече команда договорилась проверить резервную копию. Представьте, что прямо в
протоколе вы выделяете поручение и выбираете «Создать задачу» в меню ИИ. Вики
предлагает формулировку, исполнителя и срок. Вы проверяете черновик, а после
подтверждения в протоколе появляется карточка задачи.

![Идея создания задачи из выделенного текста](docs/assets/readme/ru/future-3.webp)

**Из задачи в инструкцию.** Когда проверка закончится, можно будет выбрать задачу и
превратить её описание, чек-лист и выбранные комментарии в черновик страницы. ИИ
предложит порядок действий и отметит, каких деталей не хватает. Вы отредактируете
текст, выберете раздел Вики и сохраните инструкцию со ссылкой на исходную задачу.

## Помогите улучшить Вики

Чего вашей команде не хватает в Вики? [Предложите новую функцию или сообщите об ошибке](SUPPORT.md),
помогите с переводом интерфейса или [дополните документацию](CONTRIBUTING.md).
Будем рады вашим идеям, даже если вы ещё ни разу не открывали pull request.

Одна из наших целей — попасть в [официальный каталог плагинов Kaneo][catalog],
чтобы о Вики узнало больше команд.

Если Вики вам пригодилась или просто понравилась идея, **[поставьте звезду на GitHub][project]**.
Это простой способ поддержать проект и его автора ❤️

[Документация](docs/README.md) · [Как помочь](CONTRIBUTING.md) · [Поддержка](SUPPORT.md) ·
[Безопасность](SECURITY.md) · [История изменений](CHANGELOG.md) · [Лицензия MIT](LICENSE)

[host]: https://github.com/usekaneo/kaneo/commit/91e5d74fee1be5693c86c91e1328d32a2369b928
[release]: https://github.com/usekaneo/kaneo/releases/tag/v2.52.0
[catalog]: https://kaneo.app/plugins
[project]: https://github.com/smkthat/kaneo-plugins
[compatibility]: docs/operations/compatibility.md
