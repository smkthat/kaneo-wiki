<!-- markdownlint-disable-next-line MD041 -->
<p align="center">
  <a href="README.md"><img src="docs/assets/readme/badges/en.svg"
    alt="English"></a><a href="README.ru.md"><img src="docs/assets/readme/badges/ru-current.svg"
    alt="Русский"></a>
</p>

# <picture><img src="docs/assets/readme/badges/book.svg" width="30" alt=""></picture> Wiki for Kaneo

Вики — плагин, который можно включить в своей рабочей области Kaneo.
Записывайте решения команды, пишите инструкции вместе и добавляйте в текст
карточки задач с актуальным статусом.

[![Экспериментальная версия](docs/assets/readme/badges/preview-ru.svg)][compatibility]
[![Plugin API v1](docs/assets/readme/badges/api.svg)](docs/decisions/host-integration.md)
[![Лицензия MIT](docs/assets/readme/badges/license-ru.svg)](LICENSE)

[Демо](#вики-в-действии) · [Как использовать](#как-использовать-вики) ·
[Быстрый старт](#быстрый-старт) · [Как устроено](#как-устроена-вики) ·
[Идеи](#идеи-для-развития-вики) · [Участие](#помогите-улучшить-вики)

![Знания проекта рядом с задачами. В дереве Вики открыто руководство по релизу.](docs/assets/readme/ru/cover.webp)

> [!WARNING]
> **Экспериментальная версия · Нужна сборка Kaneo с поддержкой плагинов.**
> Новые сборки превью (`./wiki`), окружение разработки (`make dev`) и пилот
> используют ядро Kaneo из [ветки `main`][core], [коммит `ed9a40fb`][host].
> В версиях [v2.52.0][release] и [v2.53.0][release53] нет Plugin Host для загрузки Вики.
>
> В рабочей среде вы используете Вики на свой риск. Плагин поставляется без гарантий.
> Перед миграцией проверьте установку и восстановление из резервной копии на отдельном стенде.
> [Требования и риски](docs/operations/compatibility.md) · [Лицензия MIT](LICENSE)

## Вики в действии

В коротком превью показана карточка задачи в чек-листе релиза. В полном ролике
Миа и Алекс пишут спецификацию для предложенной функции — тегов страниц.
В следующей задаче Алекс по истории правок находит пропущенную проверку.

<a href="docs/assets/readme/ru/promo.mp4?raw=true">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/ru/demo-still.webp">
  <source media="(max-width: 540px)" srcset="docs/assets/readme/ru/demo-small.webp">
  <img src="docs/assets/readme/ru/demo.webp"
    alt="Открыть полный ролик. В превью показана карточка DOC-24 в чек-листе релиза.">
</picture>
</a>

[Посмотреть ролик целиком (2:24, MP4)](docs/assets/readme/ru/promo.mp4?raw=true)

## Как использовать Вики

<table>
<tr>
<td width="50%" valign="top">

![Задача DOC-24 в работе, исполнитель MK, срок 19 июня](docs/assets/readme/ru/use-5.webp)

**[Докумен&shy;тация и задачи&#8239;↗](docs/user/editor.md#references-and-media)**

Вставьте карточку задачи в инструкцию, чтобы видеть статус и срок.
Нажмите на карточку, чтобы открыть задачу в Kaneo.

</td>
<td width="50%" valign="top">

![Два автора редактируют протокол](docs/assets/readme/ru/use-3.webp)

**[Протоколы встреч&#8239;↗](docs/user/editor.md#live-editing-and-recovery)**

Ведите протокол вместе. Отметьте ответ&shy;ственного через `@` и добавьте рядом
с решением задачу из Kaneo.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![Команды в руководстве с историей правок](docs/assets/readme/ru/use-4.webp)

**[Техни&shy;ческая докумен&shy;тация&#8239;↗](docs/user/editor.md#markdown-source)**

Пишите в Markdown или собирайте страницу из блоков. Добавляйте код с подсветкой,
формулы и таблицы.

</td>
<td width="50%" valign="top">

![Страница поддержки и её вложения](docs/assets/readme/ru/use-2.webp)

**[База знаний проекта&#8239;↗](docs/user/editor.md#navigation-and-links)**

Разложите инструкции по разделам. Найдите страницу в дереве и перейдите
к нужному шагу по оглавлению.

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

![Чек-лист первой недели и карточка наставника](docs/assets/readme/ru/use-6.webp)

**[Адаптация новичков&#8239;↗](docs/user/editor.md#references-and-media)**

Соберите на одной странице план первой недели, ссылки на инструкции и
карточку наставника.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![Заметка с панелью форматирования](docs/assets/readme/ru/use-1.webp)

**[Личные заметки&#8239;↗](docs/user/editor.md#write-and-arrange-blocks)**

Запишите идею или составьте свой чек-лист на странице проекта.
Заметку смогут прочитать и другие участники с доступом к проекту.

</td>
<td width="50%" valign="top">

![Вложения руководства по релизу и экспорт в ZIP](docs/assets/readme/ru/highlight-8.webp)

**[Передача мате&shy;риалов&#8239;↗](docs/user/editor.md#export-materials)**

Скачайте инструкцию в ZIP. В архив войдут Markdown, доступные вложения,
на которые ссылается текст, и ссылки на связанные документы.

</td>
</tr>
</table>

<details>
<summary>Описание всех инструментов</summary>

[Дерево страниц](docs/user/editor.md#navigation-and-links) ·
[Связь с задачей](docs/user/editor.md#link-a-task) ·
[Редактор](docs/user/editor.md#write-and-arrange-blocks) ·
[Вложения и упоминания](docs/user/editor.md#references-and-media) ·
[Вид карточек](docs/user/editor.md#card-display) ·
[Совместная работа](docs/user/editor.md#live-editing-and-recovery) ·
[Метки страниц](docs/user/editor.md#page-labels) · [Markdown](docs/user/editor.md#markdown-source) ·
[Комментарии и предложения](docs/user/editor.md#comments-and-suggestions) ·
[История и восстановление](docs/user/editor.md#history-and-restore)

</details>

## Быстрый старт

Включите Docker с Compose 2.24+ на macOS или Linux. Запустите
[локальную версию][install] из корня репозитория. Используйте только тестовые данные.

```bash
./wiki
```

1. В приватном окне откройте адрес из строки `Open`
   (по умолчанию [127.0.0.1:45881](http://127.0.0.1:45881)).
   Зарегистрируйтесь, создайте рабочую область и проект.
2. В **Настройках** под названием рабочей области выберите **Плагины** и включите **Wiki**.
3. Вернитесь в рабочую область, откройте **Вики** в боковой панели, выберите проект
   и нажмите [Новая страница](docs/user/editor.md#write-and-arrange-blocks).

Для остановки выполните `./wiki stop`. [Резервные копии и обслуживание](docs/operations/maintenance.md)

## Как устроена Вики

Блочный редактор работает на Tiptap 3. Yjs синхронизирует изменения через
HTTP-маршруты Kaneo с проверкой доступа. Плагин работает в процессе Kaneo
со своей базой PostgreSQL. Для вложений и экспорта в ZIP нужно
[подключить S3-совместимое хранилище](docs/operations/maintenance.md#storage).
[Как Вики интегрируется с Kaneo](docs/decisions/host-integration.md)

[Язык интерфейса](docs/user/editor.md#interface-language) зависит от личных
настроек каждого участника в Kaneo. Доступны русский и английский.

## Идеи для развития Вики

**Этих функций нет в экспериментальной версии.**

### От встречи к задаче

Для выделенного в протоколе поручения команда **«Создать задачу»** могла бы
открыть черновик с исполнителем и сроком.
После подтверждения в Kaneo появилась бы задача, а в протоколе — её
карточка. По запросу ИИ мог бы предложить формулировку.

![Идея создания задачи из выделенного текста протокола](docs/assets/readme/ru/future-3.webp)

### Из задачи в инструкцию

После проверки копии можно было бы собрать черновик инструкции по восстановлению
из описания задачи, чек-листа и выбранных комментариев, затем проверить шаги
и связать инструкцию с задачей.

![Идея подготовки черновика по выполненной задаче DOC-25](docs/assets/readme/ru/future-4.webp)

### Документация для каждой ветки Git

В отдельном разделе можно было бы открыть документацию из ветки или коммита,
предложить правки к инструкции для нужного релиза и после ревью отправить
их в репозиторий через pull request.

![Идея переключения веток Git и создания pull request](docs/assets/readme/ru/future-2.webp)

### От черновика до публикации

Команда могла бы включить доску редакции с карточками страниц Вики. При переносе
карточки в колонку «На ревью» редактор получил бы уведомление и смог бы сравнить
черновик с опубликованной версией. До публикации читатели видели бы прежнюю
версию. Дополнительно можно было бы подключить ИИ для краткой сводки правок.

![Идея доски страниц с автоматической сводкой правок](docs/assets/readme/ru/future-1.webp)

### Согласование с заказчиком

По временной ссылке заказчик мог бы проверить конкретную версию инструкции.
Внутренние заметки и задачи остались бы доступны только команде.

## Помогите улучшить Вики

Посмотрите, [как мы оцениваем идеи для Вики](docs/product-principles.md).
[Предложите функцию или сообщите об ошибке](SUPPORT.md),
[помогите с переводом или дополните документацию](CONTRIBUTING.md).

[Исходный код на GitHub][project] · [Каталог плагинов Kaneo][catalog] ·
[Документация](docs/README.md) · [Как помочь](CONTRIBUTING.md) · [Поддержка](SUPPORT.md) ·
[Безопасность](SECURITY.md) · [История изменений](CHANGELOG.md) · [Лицензия MIT](LICENSE)

[core]: https://github.com/usekaneo/kaneo/tree/main
[host]: https://github.com/usekaneo/kaneo/commit/ed9a40fb66dfc2a756e1023b294033dfd0b57017
[release]: https://github.com/usekaneo/kaneo/releases/tag/v2.52.0
[release53]: https://github.com/usekaneo/kaneo/releases/tag/v2.53.0
[install]: docs/operations/installation.md
[catalog]: https://kaneo.app/plugins
[project]: https://github.com/smkthat/kaneo-wiki
[compatibility]: docs/operations/compatibility.md
