<!-- markdownlint-disable-next-line MD041 -->
<p align="center">
  <a href="README.md"><img src="docs/assets/readme/badges/languages-ru.svg"
    alt="Выбран русский. Переключить на English"></a>
</p>

<h1 align="center">
  <img src="docs/assets/readme/badges/book.svg" width="30" alt=""> Wiki for Kaneo
</h1>

Вики — плагин, который можно включить в своей рабочей области Kaneo.
Записывайте решения команды, пишите инструкции вместе и добавляйте в текст
карточки задач с актуальным статусом.

<table>
<tr>
  <td><a href="docs/operations/compatibility.md"><img
    src="docs/assets/readme/badges/preview-ru.svg" alt="Экспериментальная версия"></a></td>
  <td><a href="docs/decisions/host-integration.md"><img
    src="docs/assets/readme/badges/api.svg" alt="Plugin API v1"></a></td>
  <td><a href="LICENSE"><img
    src="docs/assets/readme/badges/license-ru.svg" alt="Лицензия MIT"></a></td>
</tr>
</table>

<p align="center">
  <a href="#вики-в-действии">Демо</a> ·
  <a href="docs/features/README.ru.md">Каталог возможностей</a> ·
  <a href="#быстрый-старт">Быстрый старт</a> ·
  <a href="#как-устроена-вики">Как устроено</a> ·
  <a href="#идеи-для-развития-вики">Идеи</a> ·
  <a href="#помогите-улучшить-вики">Участие</a>
</p>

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

<a href="docs/assets/readme/ru/promo.mp4">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/ru/demo-still.webp">
  <source media="(max-width: 540px)" srcset="docs/assets/readme/ru/demo-small.webp">
  <img src="docs/assets/readme/ru/demo.webp"
    alt="Открыть полный ролик. В превью показана карточка DOC-24 в чек-листе релиза.">
</picture>
</a>

<p>&nbsp;</p>

<p align="center">
  <a href="docs/features/README.ru.md"><img src="docs/assets/readme/badges/catalog-ru.svg"
    alt="Все возможности Вики"></a><br>
  <a href="docs/assets/readme/ru/promo.mp4">Смотреть полное промо видео</a>
</p>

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
