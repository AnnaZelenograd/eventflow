/**
 * EventFlow — состояние интерфейса и пользовательские сценарии.
 *
 * Этап 2: добавление, просмотр, редактирование, архивация с отменой и отметка
 * прихода. Этап 3: поиск, фильтры, сортировка и пагинация. Этап 4: импорт CSV
 * с предпросмотром и одной транзакцией. Этап 5: экспорт резервной копии в JSON
 * и восстановление только после проверки файла и подтверждения замены.
 */

(function () {
  'use strict';

  const STATUS_TONES = {
    new: 'brand',
    confirmed: 'success',
    waitlist: 'warning',
    cancelled: 'danger'
  };

  const BACKUP_SCHEMA_VERSION = 1;
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const MAX_IMPORT_SIZE = 5 * 1024 * 1024;
  const MAX_BACKUP_SIZE = 5 * 1024 * 1024;
  const MAX_RESTORE_PROBLEMS_SHOWN = 12;

  const HEADER_ALIASES = {
    name: ['name', 'имя'],
    email: ['email', 'e-mail', 'почта', 'email участника'],
    company: ['company', 'компания', 'организация'],
    ticket: ['ticket', 'ticket_type', 'билет', 'тип билета'],
    status: ['status', 'статус'],
    checked_in: ['checked_in', 'checkedin', 'checkin', 'приход', 'пришёл'],
    registered_at: [
      'registered_at',
      'registeredat',
      'registration_date',
      'дата регистрации'
    ]
  };

  const dateTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const state = {
    settings: null,
    participants: [],
    activity: []
  };

  const formState = {
    mode: 'create',
    id: null,
    record: null,
    touched: new Set(),
    emailTaken: false,
    emailCheckToken: 0,
    saving: false
  };

  const viewState = {
    query: '',
    status: '',
    ticket: '',
    sort: 'date-desc',
    page: 1,
    pageSize: 20
  };

  const importState = {
    fileName: '',
    text: '',
    analysis: null,
    busy: false
  };

  const restoreState = {
    fileName: '',
    analysis: null,
    busy: false
  };

  let exportBusy = false;
  let viewRecordId = null;
  let els = null;

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    els = collectElements();
    bindEvents();
    loadData();
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function collectElements() {
    const metrics = new Map();
    document.querySelectorAll('[data-metric]').forEach((element) => {
      metrics.set(element.dataset.metric, element);
    });

    return {
      body: document.body,
      eventTitle: byId('event-title'),
      eventMeta: byId('event-meta'),
      loading: byId('loading-state'),
      error: byId('error-state'),
      errorMessage: byId('error-message'),
      retry: byId('retry-button'),
      dashboard: byId('dashboard'),
      participantsCount: byId('participants-count'),
      emptyState: byId('empty-state'),
      tableWrap: byId('table-wrap'),
      participantsBody: byId('participants-body'),
      activityList: byId('activity-list'),
      activityEmpty: byId('activity-empty'),
      toastRegion: byId('toast-region'),
      metrics,
      metricsNote: byId('metrics-note'),
      actionButtons: Array.from(document.querySelectorAll('[data-action]')),

      toolbar: byId('toolbar'),
      searchInput: byId('search-input'),
      filterStatus: byId('filter-status'),
      filterTicket: byId('filter-ticket'),
      sortOrder: byId('sort-order'),
      resetFilters: byId('reset-filters'),
      noResults: byId('no-results'),
      noResultsReset: byId('no-results-reset'),
      tableFooter: byId('table-footer'),
      paginationSummary: byId('pagination-summary'),
      paginationStatus: byId('pagination-status'),
      pagePrev: byId('page-prev'),
      pageNext: byId('page-next'),

      participantDialog: byId('participant-dialog'),
      participantForm: byId('participant-form'),
      formTitle: byId('participant-dialog-title'),
      submit: byId('participant-submit'),
      formError: byId('form-error'),
      checkinHint: byId('checkin-hint'),
      fields: {
        name: byId('field-name'),
        email: byId('field-email'),
        company: byId('field-company'),
        ticket: byId('field-ticket'),
        status: byId('field-status'),
        checkedIn: byId('field-checkedin')
      },
      fieldErrors: {
        name: byId('field-name-error'),
        email: byId('field-email-error'),
        company: byId('field-company-error'),
        ticket: byId('field-ticket-error'),
        status: byId('field-status-error')
      },

      viewDialog: byId('view-dialog'),
      viewName: byId('view-name'),
      viewEmail: byId('view-email'),
      viewCompany: byId('view-company'),
      viewTicket: byId('view-ticket'),
      viewStatus: byId('view-status'),
      viewRegistered: byId('view-registered'),
      viewCheckin: byId('view-checkin'),
      viewEdit: byId('view-edit'),
      viewCheckinToggle: byId('view-checkin-toggle'),
      viewArchive: byId('view-archive'),

      importDialog: byId('import-dialog'),
      importFile: byId('import-file'),
      importFileName: byId('import-file-name'),
      importError: byId('import-error'),
      importPreview: byId('import-preview'),
      importTotal: byId('import-total'),
      importValidCount: byId('import-valid-count'),
      importProblemCount: byId('import-problem-count'),
      importDuplicateCount: byId('import-duplicate-count'),
      importIssuesBlock: byId('import-issues-block'),
      importIssuesTitle: byId('import-issues-title'),
      importIssues: byId('import-issues'),
      importValidBlock: byId('import-valid-block'),
      importValidTitle: byId('import-valid-title'),
      importValidBody: byId('import-valid-body'),
      importNoValid: byId('import-no-valid'),
      importConfirm: byId('import-confirm'),

      restoreDialog: byId('restore-dialog'),
      restoreFile: byId('restore-file'),
      restoreFileName: byId('restore-file-name'),
      restoreError: byId('restore-error'),
      restorePreview: byId('restore-preview'),
      restoreStats: byId('restore-stats'),
      restoreTotal: byId('restore-total'),
      restoreActive: byId('restore-active'),
      restoreArchived: byId('restore-archived'),
      restoreActivity: byId('restore-activity'),
      restoreEvent: byId('restore-event'),
      restoreExported: byId('restore-exported'),
      restoreSchema: byId('restore-schema'),
      restoreWarning: byId('restore-warning'),
      restoreProblemsBlock: byId('restore-problems-block'),
      restoreProblemsTitle: byId('restore-problems-title'),
      restoreProblems: byId('restore-problems'),
      restoreConfirm: byId('restore-confirm')
    };
  }

  function bindEvents() {
    document.addEventListener('click', (event) => {
      const closeButton = event.target.closest('[data-close-dialog]');
      if (closeButton) {
        const dialog = closeButton.closest('dialog');
        if (dialog) {
          dialog.close();
        }
        return;
      }

      const actionButton = event.target.closest('[data-action]');
      if (actionButton) {
        handleAction(actionButton.dataset.action);
        return;
      }

      const participantButton = event.target.closest('[data-participant-action]');
      if (participantButton) {
        handleParticipantAction(
          participantButton.dataset.participantAction,
          participantButton.dataset.id
        );
      }
    });

    [
      els.participantDialog,
      els.viewDialog,
      els.importDialog,
      els.restoreDialog
    ].forEach((dialog) => {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) {
          dialog.close();
        }
      });
    });

    els.participantForm.addEventListener('submit', handleSubmit);
    els.participantForm.addEventListener('input', handleFormInput);
    els.participantForm.addEventListener('change', handleFormInput);
    els.participantForm.addEventListener('focusout', handleFormBlur);

    els.searchInput.addEventListener('input', () => {
      viewState.query = els.searchInput.value.trim();
      viewState.page = 1;
      renderParticipants();
      renderMetrics();
      updateToolbarState();
    });

    [els.filterStatus, els.filterTicket, els.sortOrder].forEach((select) => {
      select.addEventListener('change', handleViewChange);
    });

    els.resetFilters.addEventListener('click', resetView);
    els.noResultsReset.addEventListener('click', resetView);
    els.pagePrev.addEventListener('click', () => changePage(-1));
    els.pageNext.addEventListener('click', () => changePage(1));

    els.viewEdit.addEventListener('click', () => {
      const record = getViewRecord();
      if (!record) {
        return;
      }
      els.viewDialog.close();
      openForm('edit', record);
    });

    els.viewCheckinToggle.addEventListener('click', () => {
      const record = getViewRecord();
      if (!record) {
        return;
      }
      els.viewDialog.close();
      toggleCheckIn(record);
    });

    els.viewArchive.addEventListener('click', () => {
      const record = getViewRecord();
      if (!record) {
        return;
      }
      els.viewDialog.close();
      archiveParticipant(record);
    });

    els.retry.addEventListener('click', () => {
      window.location.reload();
    });

    els.importFile.addEventListener('change', handleImportFileChange);
    els.importConfirm.addEventListener('click', confirmImport);
    els.importDialog.addEventListener('close', resetImportState);

    els.restoreFile.addEventListener('change', handleRestoreFileChange);
    els.restoreConfirm.addEventListener('click', confirmRestore);
    els.restoreDialog.addEventListener('close', resetRestoreState);
  }

  /* ---------- Загрузка и обновление данных ---------- */

  async function loadData() {
    setView('loading');

    try {
      state.settings = await window.EventFlowDB.getSettings();
      populateFormOptions();
      populateFilterOptions();
      await refreshData();
      renderEventHeader();
      setView('ready');
    } catch (error) {
      console.error('[EventFlow] Не удалось загрузить данные:', error);
      els.errorMessage.textContent = describeError(error);
      setView('error');
    }
  }

  async function refreshData() {
    const [participants, activity] = await Promise.all([
      window.EventFlowDB.getParticipants({ includeArchived: true }),
      window.EventFlowDB.getActivity(8)
    ]);

    state.participants = participants;
    state.activity = activity;

    renderMetrics();
    renderParticipants();
    renderActivity();
  }

  function setView(view) {
    els.body.dataset.state = view;
    els.loading.hidden = view !== 'loading';
    els.error.hidden = view !== 'error';
    els.dashboard.hidden = view !== 'ready';

    const isReady = view === 'ready';
    els.actionButtons.forEach((button) => {
      button.disabled = !isReady;
    });
  }

  /* ---------- Отрисовка ---------- */

  function renderEventHeader() {
    const event = state.settings.event;

    if (!event) {
      return;
    }

    els.eventTitle.textContent = event.name || 'Событие без названия';

    const meta = [];
    if (event.venue) {
      meta.push(event.venue);
    }
    const capacity = Number(event.capacity);
    if (Number.isFinite(capacity) && capacity > 0) {
      meta.push(`до ${capacity} участников`);
    }
    els.eventMeta.textContent = meta.join(' · ');

    document.title = `EventFlow — ${event.name || 'участники события'}`;
  }

  function getActiveParticipants() {
    return state.participants.filter((participant) => !participant.archivedAt);
  }

  function renderMetrics() {
    const visible = getFilteredParticipants();

    setMetric('total', visible.length);
    setMetric(
      'confirmed',
      visible.filter((participant) => participant.status === 'confirmed').length
    );
    setMetric(
      'checkedin',
      visible.filter((participant) => participant.checkedIn === true).length
    );
    setMetric(
      'waitlist',
      visible.filter((participant) => participant.status === 'waitlist').length
    );

    els.metricsNote.hidden = !isViewFiltered();
  }

  function setMetric(name, value) {
    const element = els.metrics.get(name);
    if (element) {
      element.textContent = new Intl.NumberFormat('ru-RU').format(value);
    }
  }

  function renderParticipants() {
    const active = getActiveParticipants();
    const filtered = getFilteredParticipants();
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / viewState.pageSize));
    viewState.page = Math.min(Math.max(1, viewState.page), totalPages);

    const start = (viewState.page - 1) * viewState.pageSize;
    const pageItems = filtered.slice(start, start + viewState.pageSize);

    const hasActive = active.length > 0;
    const hasResults = total > 0;

    els.toolbar.hidden = !hasActive && !isViewFiltered();
    els.emptyState.hidden = hasActive;
    els.noResults.hidden = !(hasActive && !hasResults);
    els.tableWrap.hidden = !hasResults;
    els.tableFooter.hidden = !hasResults;

    if (!hasActive) {
      els.participantsCount.textContent = '';
      els.participantsBody.replaceChildren();
      updateToolbarState();
      return;
    }

    if (!hasResults) {
      els.participantsCount.textContent = 'Найдено 0 участников';
      updateToolbarState();
      return;
    }

    const from = start + 1;
    const to = start + pageItems.length;
    els.participantsCount.textContent = isViewFiltered()
      ? `Найдено ${total} из ${active.length}`
      : `Активных записей: ${active.length}`;
    els.paginationSummary.textContent = `Показано ${from}–${to} из ${total}`;
    els.paginationStatus.textContent = `Страница ${viewState.page} из ${totalPages}`;
    els.pagePrev.disabled = viewState.page <= 1;
    els.pageNext.disabled = viewState.page >= totalPages;

    els.participantsBody.replaceChildren(...pageItems.map(buildParticipantRow));
    updateToolbarState();
  }

  function isViewFiltered() {
    return Boolean(viewState.query || viewState.status || viewState.ticket);
  }

  function getFilteredParticipants() {
    const query = viewState.query.toLowerCase();
    let list = getActiveParticipants();

    if (viewState.status) {
      list = list.filter(
        (participant) => participant.status === viewState.status
      );
    }

    if (viewState.ticket) {
      list = list.filter(
        (participant) => participant.ticket === viewState.ticket
      );
    }

    if (query) {
      list = list.filter((participant) => {
        const fields = [
          participant.name,
          participant.email,
          participant.company
        ];
        return fields.some((value) =>
          String(value || '').toLowerCase().includes(query)
        );
      });
    }

    return sortParticipants(list, viewState.sort);
  }

  function sortParticipants(list, sort) {
    const sorted = list.slice();

    switch (sort) {
      case 'name-asc':
        sorted.sort((a, b) =>
          String(a.name || '').localeCompare(String(b.name || ''), 'ru', {
            sensitivity: 'base'
          })
        );
        break;
      case 'name-desc':
        sorted.sort((a, b) =>
          String(b.name || '').localeCompare(String(a.name || ''), 'ru', {
            sensitivity: 'base'
          })
        );
        break;
      case 'date-asc':
        sorted.sort((a, b) =>
          String(a.registeredAt || '').localeCompare(String(b.registeredAt || ''))
        );
        break;
      case 'date-desc':
      default:
        sorted.sort((a, b) =>
          String(b.registeredAt || '').localeCompare(String(a.registeredAt || ''))
        );
    }

    return sorted;
  }

  function handleViewChange(event) {
    const target = event.target;

    if (target === els.filterStatus) {
      viewState.status = target.value;
    }
    if (target === els.filterTicket) {
      viewState.ticket = target.value;
    }
    if (target === els.sortOrder) {
      viewState.sort = target.value;
    }

    viewState.page = 1;
    renderParticipants();
    renderMetrics();
    updateToolbarState();
  }

  function changePage(delta) {
    viewState.page += delta;
    renderParticipants();
  }

  function resetView() {
    viewState.query = '';
    viewState.status = '';
    viewState.ticket = '';
    viewState.sort = 'date-desc';
    viewState.page = 1;

    els.searchInput.value = '';
    els.filterStatus.value = '';
    els.filterTicket.value = '';
    els.sortOrder.value = 'date-desc';

    renderParticipants();
    renderMetrics();
    updateToolbarState();
  }

  function updateToolbarState() {
    const isDefaultSort = viewState.sort === 'date-desc';
    els.resetFilters.disabled =
      !viewState.query &&
      !viewState.status &&
      !viewState.ticket &&
      isDefaultSort;
    els.metricsNote.hidden = !isViewFiltered();
  }

  function buildParticipantRow(participant) {
    const row = document.createElement('tr');

    const participantCell = document.createElement('td');
    participantCell.className = 'cell-participant';

    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = getInitials(participant.name);

    const info = document.createElement('span');
    info.className = 'cell-participant__info';

    const name = document.createElement('span');
    name.className = 'cell-participant__name';
    name.textContent = participant.name || 'Без имени';
    info.append(name);

    const metaParts = [participant.email, participant.company].filter(Boolean);
    if (metaParts.length > 0) {
      const meta = document.createElement('span');
      meta.className = 'cell-participant__meta';
      meta.textContent = metaParts.join(' · ');
      info.append(meta);
    }

    participantCell.append(avatar, info);

    const ticketCell = document.createElement('td');
    ticketCell.textContent = getLabel(state.settings.tickets, participant.ticket);

    const statusCell = document.createElement('td');
    const tone = STATUS_TONES[participant.status] || 'muted';
    const badge = document.createElement('span');
    badge.className = `badge badge--${tone}`;
    badge.textContent = getLabel(state.settings.statuses, participant.status);
    statusCell.append(badge);

    const dateCell = document.createElement('td');
    dateCell.className = 'cell-date';
    dateCell.textContent = formatDate(participant.registeredAt);

    const checkInCell = document.createElement('td');
    checkInCell.append(buildCheckInChip(participant));

    row.append(
      participantCell,
      ticketCell,
      statusCell,
      dateCell,
      checkInCell,
      buildActionsCell(participant)
    );

    return row;
  }

  function buildCheckInChip(participant) {
    const chip = document.createElement('span');

    if (participant.status !== 'confirmed') {
      chip.className = 'cell-muted';
      chip.textContent = '—';
      chip.title = 'Отметка прихода доступна только подтверждённым участникам';
      chip.setAttribute('aria-label', chip.title);
      return chip;
    }

    if (participant.checkedIn === true) {
      chip.className = 'badge badge--success';
      chip.textContent = 'Пришёл';
    } else {
      chip.className = 'badge badge--muted';
      chip.textContent = 'Ожидается';
    }

    return chip;
  }

  function buildActionsCell(participant) {
    const cell = document.createElement('td');
    cell.className = 'cell-actions';

    const openButton = makeActionButton('open', 'Открыть', participant.id);
    openButton.title = 'Открыть карточку участника';

    const editButton = makeActionButton('edit', 'Изменить', participant.id);
    editButton.title = 'Изменить данные участника';

    const checkInButton = makeActionButton(
      'checkin',
      participant.checkedIn ? 'Снять' : 'Отметить',
      participant.id
    );

    if (participant.status !== 'confirmed') {
      checkInButton.disabled = true;
      checkInButton.title =
        'Отметка прихода доступна только подтверждённым участникам';
    } else {
      checkInButton.title = participant.checkedIn
        ? 'Снять отметку прихода'
        : 'Отметить приход';
    }

    const archiveButton = makeActionButton('archive', 'В архив', participant.id);
    archiveButton.title = 'Переместить участника в архив';

    cell.append(openButton, editButton, checkInButton, archiveButton);
    return cell;
  }

  function makeActionButton(action, label, id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn--sm btn--ghost';
    button.dataset.participantAction = action;
    button.dataset.id = id;
    button.textContent = label;
    return button;
  }

  function renderActivity() {
    const items = state.activity;

    els.activityList.hidden = items.length === 0;
    els.activityEmpty.hidden = items.length > 0;
    els.activityList.replaceChildren(...items.map(buildActivityItem));
  }

  function buildActivityItem(record) {
    const item = document.createElement('li');
    item.className = 'activity-item';

    const dot = document.createElement('span');
    dot.className = `activity-item__dot activity-item__dot--${
      record.tone || 'brand'
    }`;
    dot.setAttribute('aria-hidden', 'true');

    const body = document.createElement('span');
    body.className = 'activity-item__body';

    const text = document.createElement('span');
    text.className = 'activity-item__text';
    text.textContent = record.message || record.type || 'Действие';

    const time = document.createElement('time');
    time.className = 'activity-item__time';
    if (record.createdAt) {
      time.dateTime = record.createdAt;
    }
    time.textContent = formatDate(record.createdAt);

    body.append(text, time);
    item.append(dot, body);
    return item;
  }

  /* ---------- Форма участника ---------- */

  function populateFormOptions() {
    fillSelect(els.fields.status, state.settings.statuses);
    fillSelect(els.fields.ticket, state.settings.tickets);
  }

  function populateFilterOptions() {
    fillSelect(els.filterStatus, state.settings.statuses, 'Все статусы');
    fillSelect(els.filterTicket, state.settings.tickets, 'Все билеты');
  }

  function fillSelect(select, options, placeholder) {
    const optionElements = options.map(({ value, label }) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      return option;
    });

    if (placeholder) {
      const placeholderOption = document.createElement('option');
      placeholderOption.value = '';
      placeholderOption.textContent = placeholder;
      optionElements.unshift(placeholderOption);
    }

    select.replaceChildren(...optionElements);
  }

  function openForm(mode, record = null) {
    formState.mode = mode;
    formState.id = record ? record.id : null;
    formState.record = record;
    formState.touched = new Set();
    formState.emailTaken = false;
    formState.emailCheckToken += 1;
    formState.saving = false;

    populateFormOptions();

    els.fields.name.value = record ? record.name || '' : '';
    els.fields.email.value = record ? record.email || '' : '';
    els.fields.company.value = record ? record.company || '' : '';
    els.fields.ticket.value =
      record && record.ticket
        ? record.ticket
        : (state.settings.tickets[0] && state.settings.tickets[0].value) || '';
    els.fields.status.value = record && record.status ? record.status : 'new';
    els.fields.checkedIn.checked =
      Boolean(record && record.checkedIn) && record.status === 'confirmed';

    els.formTitle.textContent =
      mode === 'edit' ? 'Изменить участника' : 'Новый участник';
    els.formError.textContent = '';
    els.submit.textContent = 'Сохранить';

    syncCheckInControl();
    validateForm();

    els.participantDialog.showModal();
    els.fields.name.focus();
  }

  function handleAction(action) {
    if (action === 'add') {
      openForm('create');
      return;
    }

    if (action === 'import') {
      openImportDialog();
      return;
    }

    if (action === 'export') {
      exportBackup();
      return;
    }

    if (action === 'restore') {
      openRestoreDialog();
    }
  }

  function handleFormInput(event) {
    const field = event.target;
    if (!field || !field.name) {
      return;
    }

    if (field.name === 'status') {
      syncCheckInControl();
    }

    if (field.name === 'email') {
      formState.emailTaken = false;
    }

    els.formError.textContent = '';
    validateForm();
  }

  function handleFormBlur(event) {
    const field = event.target;
    if (!field || !field.name) {
      return;
    }

    formState.touched.add(field.name);

    if (field.name === 'email') {
      checkEmailAvailability().then(() => {
        if (els.participantDialog.open) {
          validateForm();
        }
      });
      return;
    }

    validateForm();
  }

  function syncCheckInControl() {
    const isConfirmed = els.fields.status.value === 'confirmed';
    const checkbox = els.fields.checkedIn;

    checkbox.disabled = !isConfirmed;
    if (!isConfirmed) {
      checkbox.checked = false;
    }

    els.checkinHint.textContent = isConfirmed
      ? 'Отметьте, если участник уже пришёл на событие.'
      : 'Отметка доступна только для статуса «Подтверждён».';
  }

  function collectFormValues() {
    return {
      name: els.fields.name.value.trim(),
      email: els.fields.email.value.trim(),
      company: els.fields.company.value.trim(),
      ticket: els.fields.ticket.value,
      status: els.fields.status.value,
      checkedIn: els.fields.checkedIn.checked
    };
  }

  function validateForm({ showAll = false } = {}) {
    const values = collectFormValues();
    const errors = {};

    if (!values.name) {
      errors.name = 'Укажите имя участника.';
    }

    if (!values.email) {
      errors.email = 'Укажите email участника.';
    } else if (!EMAIL_PATTERN.test(values.email)) {
      errors.email = 'Введите email в формате name@example.com.';
    } else if (formState.emailTaken) {
      errors.email = 'Этот email уже используется. Укажите другой.';
    }

    if (!isAllowedValue(state.settings.statuses, values.status)) {
      errors.status = 'Выберите статус из списка.';
    }

    if (!isAllowedValue(state.settings.tickets, values.ticket)) {
      errors.ticket = 'Выберите тип билета из списка.';
    }

    const shouldShow = (name) => showAll || formState.touched.has(name);

    ['name', 'email', 'company', 'ticket', 'status'].forEach((field) => {
      setFieldError(field, shouldShow(field) ? errors[field] || '' : '');
    });

    const isValid = Object.keys(errors).length === 0;
    els.submit.disabled = !isValid || formState.saving;
    return errors;
  }

  function setFieldError(field, message) {
    const errorElement = els.fieldErrors[field];
    const input = els.fields[field];

    if (errorElement) {
      errorElement.textContent = message;
    }

    if (input) {
      if (message) {
        input.setAttribute('aria-invalid', 'true');
      } else {
        input.removeAttribute('aria-invalid');
      }
    }
  }

  async function checkEmailAvailability() {
    const email = window.EventFlowDB.normalizeEmail(els.fields.email.value);

    if (!EMAIL_PATTERN.test(email)) {
      formState.emailTaken = false;
      return;
    }

    const token = ++formState.emailCheckToken;
    let existing = null;

    try {
      existing = await window.EventFlowDB.findParticipantByEmail(email);
    } catch (error) {
      console.error('[EventFlow] Не удалось проверить email:', error);
      return;
    }

    if (token !== formState.emailCheckToken) {
      return;
    }

    const isSameRecord =
      formState.mode === 'edit' && existing && existing.id === formState.id;
    formState.emailTaken = Boolean(existing) && !isSameRecord;
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (formState.saving) {
      return;
    }

    const errors = validateForm({ showAll: true });
    if (Object.keys(errors).length > 0) {
      const firstInvalid = ['name', 'email', 'ticket', 'status'].find(
        (field) => errors[field]
      );
      if (firstInvalid) {
        els.fields[firstInvalid].focus();
      }
      return;
    }

    formState.saving = true;
    els.submit.disabled = true;
    els.submit.textContent = 'Сохраняем…';
    els.formError.textContent = '';

    try {
      await checkEmailAvailability();
      if (formState.emailTaken) {
        validateForm({ showAll: true });
        els.fields.email.focus();
        return;
      }

      const values = collectFormValues();
      const existing = formState.record;
      const participant = {
        id: existing ? existing.id : window.EventFlowDB.createId(),
        name: values.name,
        email: window.EventFlowDB.normalizeEmail(values.email),
        company: values.company,
        ticket: values.ticket,
        status: values.status,
        checkedIn: values.status === 'confirmed' ? values.checkedIn : false,
        registeredAt: existing
          ? existing.registeredAt
          : new Date().toISOString(),
        archivedAt: existing ? existing.archivedAt : null
      };

      const isEdit = formState.mode === 'edit';
      const activity = window.EventFlowDB.makeActivity({
        type: isEdit ? 'participant-updated' : 'participant-created',
        tone: isEdit ? 'brand' : 'success',
        participantId: participant.id,
        message: isEdit
          ? `Изменён участник: ${participant.name}`
          : `Добавлен участник: ${participant.name}`
      });

      await window.EventFlowDB.saveParticipantWithActivity(
        participant,
        activity
      );

      els.participantDialog.close();
      await refreshData();
      showToast(
        isEdit
          ? 'Изменения сохранены.'
          : `Участник «${participant.name}» добавлен.`,
        'success'
      );
    } catch (error) {
      console.error('[EventFlow] Не удалось сохранить участника:', error);

      if (error && error.name === 'ConstraintError') {
        formState.emailTaken = true;
        validateForm({ showAll: true });
        els.fields.email.focus();
        els.formError.textContent =
          'Этот email уже используется. Укажите другой email.';
      } else {
        els.formError.textContent = `Не удалось сохранить участника. ${
          (error && error.message) || 'Попробуйте ещё раз.'
        }`;
      }
    } finally {
      formState.saving = false;
      els.submit.textContent = 'Сохранить';
      if (els.participantDialog.open) {
        validateForm({ showAll: true });
      }
    }
  }

  /* ---------- Действия с участником ---------- */

  function handleParticipantAction(action, id) {
    const record = state.participants.find((participant) => participant.id === id);
    if (!record) {
      return;
    }

    switch (action) {
      case 'open':
        openView(record);
        break;
      case 'edit':
        openForm('edit', record);
        break;
      case 'checkin':
        toggleCheckIn(record);
        break;
      case 'archive':
        archiveParticipant(record);
        break;
      default:
        break;
    }
  }

  function openView(record) {
    viewRecordId = record.id;

    els.viewName.textContent = record.name || '—';
    els.viewEmail.textContent = record.email || '—';
    els.viewCompany.textContent = record.company || '—';
    els.viewTicket.textContent =
      getLabel(state.settings.tickets, record.ticket) || '—';
    els.viewStatus.textContent =
      getLabel(state.settings.statuses, record.status) || record.status || '—';
    els.viewRegistered.textContent = formatDate(record.registeredAt);

    if (record.status !== 'confirmed') {
      els.viewCheckin.textContent =
        'Недоступно: статус участника не «Подтверждён»';
    } else {
      els.viewCheckin.textContent = record.checkedIn ? 'Пришёл' : 'Ожидается';
    }

    const canToggle = record.status === 'confirmed';
    els.viewCheckinToggle.disabled = !canToggle;
    els.viewCheckinToggle.textContent = record.checkedIn
      ? 'Снять отметку'
      : 'Отметить приход';
    els.viewCheckinToggle.title = canToggle
      ? ''
      : 'Отметка доступна только подтверждённым участникам';

    els.viewDialog.showModal();
  }

  function getViewRecord() {
    return state.participants.find(
      (participant) => participant.id === viewRecordId
    );
  }

  async function toggleCheckIn(record) {
    if (record.status !== 'confirmed') {
      showToast(
        'Отметка прихода доступна только подтверждённым участникам.',
        'warning'
      );
      return;
    }

    const nextValue = !record.checkedIn;

    try {
      await window.EventFlowDB.setCheckedIn(
        record.id,
        nextValue,
        window.EventFlowDB.makeActivity({
          type: nextValue ? 'check-in' : 'check-out',
          tone: nextValue ? 'success' : 'brand',
          participantId: record.id,
          message: `${
            nextValue ? 'Отмечен приход' : 'Снята отметка прихода'
          }: ${record.name}`
        })
      );

      await refreshData();
      showToast(
        nextValue
          ? `Приход отмечен: ${record.name}.`
          : `Отметка прихода снята: ${record.name}.`,
        'success'
      );
    } catch (error) {
      console.error('[EventFlow] Не удалось изменить отметку:', error);
      showToast(
        'Не удалось изменить отметку прихода. Попробуйте ещё раз.',
        'danger'
      );
    }
  }

  async function archiveParticipant(record) {
    try {
      await window.EventFlowDB.setArchivedAt(
        record.id,
        new Date().toISOString(),
        window.EventFlowDB.makeActivity({
          type: 'participant-archived',
          tone: 'warning',
          participantId: record.id,
          message: `Участник архивирован: ${record.name}`
        })
      );

      await refreshData();
      showToast(`Участник «${record.name}» перемещён в архив.`, 'info', {
        action: {
          label: 'Отменить',
          onClick: () => undoArchive(record)
        }
      });
    } catch (error) {
      console.error('[EventFlow] Не удалось архивировать участника:', error);
      showToast('Не удалось архивировать участника. Попробуйте ещё раз.', 'danger');
    }
  }

  async function undoArchive(record) {
    try {
      await window.EventFlowDB.setArchivedAt(
        record.id,
        null,
        window.EventFlowDB.makeActivity({
          type: 'participant-unarchived',
          tone: 'brand',
          participantId: record.id,
          message: `Архивация отменена: ${record.name}`
        })
      );

      await refreshData();
      showToast(`Архивация отменена: ${record.name}.`, 'success');
    } catch (error) {
      console.error('[EventFlow] Не удалось отменить архивацию:', error);
      showToast(
        'Не удалось отменить архивацию. Попробуйте ещё раз.',
        'danger'
      );
    }
  }

  /* ---------- Импорт CSV ---------- */

  function openImportDialog() {
    resetImportState();
    els.importDialog.showModal();
    els.importFile.focus();
  }

  function resetImportState() {
    importState.fileName = '';
    importState.text = '';
    importState.analysis = null;
    importState.busy = false;

    if (!els) {
      return;
    }

    els.importFile.value = '';
    els.importFile.disabled = false;
    els.importFileName.textContent = 'Файл не выбран';
    els.importError.textContent = '';
    resetImportPreview();
  }

  function resetImportPreview() {
    els.importPreview.hidden = true;
    els.importIssuesBlock.hidden = true;
    els.importValidBlock.hidden = true;
    els.importNoValid.hidden = true;
    els.importIssues.replaceChildren();
    els.importValidBody.replaceChildren();
    els.importIssuesTitle.textContent = 'Ошибки и дубликаты';
    els.importValidTitle.textContent = 'К импорту';
    els.importTotal.textContent = '0';
    els.importValidCount.textContent = '0';
    els.importProblemCount.textContent = '0';
    els.importDuplicateCount.textContent = '0';
    updateImportConfirm();
  }

  function updateImportConfirm() {
    const count = importState.analysis ? importState.analysis.validCount : 0;

    els.importConfirm.disabled = importState.busy || count === 0;
    els.importConfirm.textContent = importState.busy
      ? 'Импортируем…'
      : `Импортировать корректные (${formatNumber(count)})`;
  }

  function showImportFileError(message) {
    importState.analysis = null;
    importState.text = '';
    els.importError.textContent = message;
    resetImportPreview();
  }

  async function handleImportFileChange(event) {
    const file = event.target.files && event.target.files[0];

    if (!file) {
      importState.fileName = '';
      importState.text = '';
      importState.analysis = null;
      els.importFileName.textContent = 'Файл не выбран';
      els.importError.textContent = '';
      resetImportPreview();
      return;
    }

    importState.fileName = file.name;
    importState.text = '';
    importState.analysis = null;
    els.importFileName.textContent = `${file.name} · ${formatFileSize(
      file.size
    )}`;
    els.importError.textContent = '';
    resetImportPreview();

    if (!/\.csv$/i.test(file.name)) {
      showImportFileError('Выберите файл с расширением .csv.');
      return;
    }

    if (file.size > MAX_IMPORT_SIZE) {
      showImportFileError(
        'Файл больше 5 МБ. Разделите его на части и повторите импорт.'
      );
      return;
    }

    els.importFile.disabled = true;
    els.importFileName.textContent = `${file.name} · ${formatFileSize(
      file.size
    )} · читаем…`;

    try {
      const text = await readFileText(file);
      const analysis = analyzeCsv(text, state.participants);

      importState.text = text;
      importState.analysis = analysis;
      els.importFileName.textContent = `${file.name} · ${formatFileSize(
        file.size
      )}`;
      renderImportPreview();
    } catch (error) {
      console.error('[EventFlow] Не удалось разобрать CSV:', error);
      els.importFileName.textContent = `${file.name} · ${formatFileSize(
        file.size
      )}`;
      showImportFileError(
        (error && error.message) ||
          'Не удалось прочитать файл. Проверьте формат CSV и кодировку UTF-8.'
      );
    } finally {
      els.importFile.disabled = false;
      // Сбрасываем нативный input, чтобы можно было выбрать тот же файл снова.
      event.target.value = '';
    }
  }

  async function readFileText(file) {
    const buffer = await file.arrayBuffer();

    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch (utf8Error) {
      try {
        return new TextDecoder('windows-1251').decode(buffer);
      } catch (fallbackError) {
        throw new Error(
          'Не удалось прочитать файл. Сохраните его в кодировке UTF-8 и попробуйте снова.'
        );
      }
    }
  }

  function analyzeCsv(text, existingParticipants) {
    const records = parseCsv(text);
    const header = records[0];
    const dataRows = records.slice(1);

    if (!dataRows.length) {
      throw new Error(
        'В файле есть только заголовок. Добавьте строки с участниками и повторите импорт.'
      );
    }

    const headerIndexes = mapHeaderIndexes(header.fields);
    const missing = ['name', 'email'].filter(
      (key) => headerIndexes[key] === undefined
    );

    if (missing.length > 0) {
      throw new Error(
        `В заголовке нет обязательных колонок: ${missing.join(
          ', '
        )}. Ожидается строка вида name,email,company,ticket,status,checked_in,registered_at.`
      );
    }

    const hasColumn = (key) => headerIndexes[key] !== undefined;
    const statusLookup = buildValueLookup(state.settings.statuses);
    const ticketLookup = buildValueLookup(state.settings.tickets);
    const defaultTicket =
      (state.settings.tickets[0] && state.settings.tickets[0].value) || '';
    const defaultStatus =
      (state.settings.statuses[0] && state.settings.statuses[0].value) || 'new';

    const existingEmails = new Map();
    (existingParticipants || []).forEach((participant) => {
      existingEmails.set(
        window.EventFlowDB.normalizeEmail(participant.email),
        participant
      );
    });

    const seenEmails = new Map();

    const rows = dataRows.map((record) => {
      const read = (key) => {
        const index = headerIndexes[key];
        if (index === undefined) {
          return '';
        }
        return String(record.fields[index] ?? '').trim();
      };

      const name = read('name');
      const emailRaw = read('email');
      const email = window.EventFlowDB.normalizeEmail(emailRaw);
      const company = read('company');
      const ticketRaw = hasColumn('ticket') ? read('ticket') : '';
      const statusRaw = hasColumn('status') ? read('status') : '';
      const checkedRaw = read('checked_in');
      const registeredRaw = read('registered_at');
      const reasons = [];

      if (!name) {
        reasons.push('Не указано имя участника.');
      }

      if (!emailRaw) {
        reasons.push('Не указан email участника.');
      } else if (!EMAIL_PATTERN.test(email)) {
        reasons.push(
          `Некорректный email «${shortenValue(
            emailRaw
          )}». Укажите адрес вида name@example.com.`
        );
      }

      const ticket = ticketRaw
        ? resolveImportValue(ticketLookup, ticketRaw)
        : defaultTicket;
      if (ticketRaw && !ticket) {
        reasons.push(
          `Недопустимый тип билета «${shortenValue(
            ticketRaw
          )}». Допустимо: ${allowedValues(state.settings.tickets)}.`
        );
      }

      const status = statusRaw
        ? resolveImportValue(statusLookup, statusRaw)
        : defaultStatus;
      if (statusRaw && !status) {
        reasons.push(
          `Недопустимый статус «${shortenValue(
            statusRaw
          )}». Допустимо: ${allowedValues(state.settings.statuses)}.`
        );
      }

      const checkedIn = parseImportBoolean(checkedRaw);
      if (checkedIn === null) {
        reasons.push(
          `Непонятное значение прихода «${shortenValue(
            checkedRaw
          )}». Укажите true или false.`
        );
      } else if (checkedIn && status && status !== 'confirmed') {
        reasons.push(
          'Отметка о прибытии допустима только для статуса «Подтверждён».'
        );
      }

      const registered = parseRegisteredAt(registeredRaw);
      if (registered.error) {
        reasons.push(registered.error);
      }

      const duplicateReasons = [];

      if (!reasons.length && email && EMAIL_PATTERN.test(email)) {
        const existing = existingEmails.get(email);
        const firstLine = seenEmails.get(email);

        if (existing) {
          duplicateReasons.push(
            existing.archivedAt
              ? 'Участник с таким email уже есть в архиве.'
              : 'Участник с таким email уже есть в списке.'
          );
        } else if (firstLine) {
          duplicateReasons.push(
            `Такой email уже встречался в файле (строка ${firstLine}).`
          );
        }
      }

      const isDuplicate = duplicateReasons.length > 0;
      const kind =
        reasons.length > 0 ? 'error' : isDuplicate ? 'duplicate' : 'valid';

      let participant = null;

      if (kind === 'valid') {
        participant = {
          id: window.EventFlowDB.createId(),
          name,
          email,
          company,
          ticket,
          status,
          checkedIn: status === 'confirmed' ? checkedIn === true : false,
          registeredAt: registered.value,
          archivedAt: null
        };
        seenEmails.set(email, record.line);
      }

      return {
        line: record.line,
        kind,
        reasons: [...reasons, ...duplicateReasons],
        participant
      };
    });

    const validRows = rows.filter((row) => row.kind === 'valid');
    const duplicateRows = rows.filter((row) => row.kind === 'duplicate');
    const errorRows = rows.filter((row) => row.kind === 'error');

    return {
      rows,
      validRows,
      totalRows: dataRows.length,
      validCount: validRows.length,
      duplicateCount: duplicateRows.length,
      errorCount: errorRows.length,
      problemCount: duplicateRows.length + errorRows.length
    };
  }

  function parseCsv(text) {
    const source = String(text || '').replace(/^\uFEFF/, '');

    if (!source.trim()) {
      throw new Error(
        'Файл пустой. Выберите CSV с заголовком и строками участников.'
      );
    }

    const delimiter = detectDelimiter(source);
    const rows = [];
    let record = [];
    let field = '';
    let inQuotes = false;
    let line = 1;
    let recordLine = 1;

    for (let index = 0; index < source.length; index += 1) {
      const char = source[index];

      if (inQuotes) {
        if (char === '"') {
          if (source[index + 1] === '"') {
            field += '"';
            index += 1;
          } else {
            inQuotes = false;
          }
        } else {
          if (char === '\n') {
            line += 1;
          }
          field += char;
        }
        continue;
      }

      if (char === '"' && field === '') {
        inQuotes = true;
        continue;
      }

      if (char === delimiter) {
        record.push(field);
        field = '';
        continue;
      }

      if (char === '\r') {
        continue;
      }

      if (char === '\n') {
        record.push(field);
        rows.push({ fields: record, line: recordLine });
        record = [];
        field = '';
        line += 1;
        recordLine = line;
        continue;
      }

      field += char;
    }

    if (inQuotes) {
      throw new Error(
        'В файле не закрыта кавычка. Проверьте строки с полями в кавычках.'
      );
    }

    if (field !== '' || record.length > 0) {
      record.push(field);
      rows.push({ fields: record, line: recordLine });
    }

    return rows.filter((row) =>
      row.fields.some((value) => String(value).trim() !== '')
    );
  }

  function detectDelimiter(source) {
    const firstLine = source.split(/\r?\n/, 1)[0] || '';
    const candidates = [',', ';', '\t'];
    let best = ',';
    let bestCount = 0;

    candidates.forEach((candidate) => {
      const count = firstLine.split(candidate).length - 1;
      if (count > bestCount) {
        best = candidate;
        bestCount = count;
      }
    });

    return best;
  }

  function mapHeaderIndexes(fields) {
    const aliases = new Map();

    Object.entries(HEADER_ALIASES).forEach(([key, names]) => {
      names.forEach((name) => aliases.set(normalizeHeader(name), key));
    });

    const indexes = {};

    fields.forEach((field, index) => {
      const key = aliases.get(normalizeHeader(field));
      if (key && indexes[key] === undefined) {
        indexes[key] = index;
      }
    });

    return indexes;
  }

  function normalizeHeader(value) {
    return String(value || '')
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[\s-]+/g, '_');
  }

  function buildValueLookup(dictionary) {
    const lookup = new Map();

    (dictionary || []).forEach(({ value, label }) => {
      if (value) {
        lookup.set(normalizeLookupKey(value), value);
      }
      if (label) {
        lookup.set(normalizeLookupKey(label), value);
      }
    });

    return lookup;
  }

  function normalizeLookupKey(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ');
  }

  function resolveImportValue(lookup, rawValue) {
    return lookup.get(normalizeLookupKey(rawValue)) || '';
  }

  function parseImportBoolean(rawValue) {
    const value = normalizeLookupKey(rawValue);

    if (['', 'false', '0', 'no', 'n', 'нет'].includes(value)) {
      return false;
    }

    if (['true', '1', 'yes', 'y', 'да'].includes(value)) {
      return true;
    }

    return null;
  }

  function parseRegisteredAt(rawValue) {
    const value = String(rawValue || '').trim();

    if (!value) {
      return { value: new Date().toISOString() };
    }

    const local = value.match(
      /^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
    );

    if (local) {
      const day = Number(local[1]);
      const month = Number(local[2]);
      const year = Number(local[3]);
      const hours = Number(local[4] || 0);
      const minutes = Number(local[5] || 0);
      const seconds = Number(local[6] || 0);
      const date = new Date(year, month - 1, day, hours, minutes, seconds);

      if (
        date.getFullYear() === year &&
        date.getMonth() === month - 1 &&
        date.getDate() === day
      ) {
        return { value: date.toISOString() };
      }
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return {
        error: `Некорректная дата регистрации «${shortenValue(
          value
        )}». Укажите дату в формате ГГГГ-ММ-ДД или ДД.ММ.ГГГГ.`
      };
    }

    return { value: date.toISOString() };
  }

  function allowedValues(dictionary) {
    return (dictionary || []).map((entry) => entry.value).join(', ');
  }

  function renderImportPreview() {
    const analysis = importState.analysis;

    if (!analysis) {
      resetImportPreview();
      return;
    }

    els.importPreview.hidden = false;
    els.importError.textContent = '';
    els.importTotal.textContent = formatNumber(analysis.totalRows);
    els.importValidCount.textContent = formatNumber(analysis.validCount);
    els.importProblemCount.textContent = formatNumber(analysis.problemCount);
    els.importDuplicateCount.textContent = formatNumber(
      analysis.duplicateCount
    );

    const problems = analysis.rows.filter((row) => row.kind !== 'valid');
    els.importIssuesBlock.hidden = problems.length === 0;
    els.importIssuesTitle.textContent = `Ошибки и дубликаты (${formatNumber(
      problems.length
    )})`;
    els.importIssues.replaceChildren(...problems.map(buildImportIssue));

    els.importValidBlock.hidden = analysis.validCount === 0;
    els.importValidTitle.textContent = `К импорту (${formatNumber(
      analysis.validCount
    )})`;
    els.importValidBody.replaceChildren(
      ...analysis.validRows.map(buildImportPreviewRow)
    );
    els.importNoValid.hidden = analysis.validCount > 0;

    updateImportConfirm();
  }

  function buildImportIssue(row) {
    const item = document.createElement('li');
    item.className = `import-issue import-issue--${row.kind}`;

    const line = document.createElement('span');
    line.className = 'import-issue__line';
    line.textContent = `Строка ${row.line}`;

    const body = document.createElement('span');
    body.className = 'import-issue__body';

    const kind = document.createElement('span');
    kind.className = 'import-issue__kind';
    kind.textContent = row.kind === 'duplicate' ? 'Дубликат' : 'Ошибка';

    const text = document.createElement('span');
    text.className = 'import-issue__text';
    text.textContent = row.reasons.join(' ');

    body.append(kind, text);
    item.append(line, body);
    return item;
  }

  function buildImportPreviewRow(row) {
    const participant = row.participant;
    const tr = document.createElement('tr');

    const lineCell = document.createElement('td');
    lineCell.className = 'import-table__line';
    lineCell.textContent = String(row.line);

    const nameCell = document.createElement('td');
    nameCell.textContent = participant.name;

    const emailCell = document.createElement('td');
    emailCell.textContent = participant.email;

    const companyCell = document.createElement('td');
    companyCell.textContent = participant.company || '—';

    const ticketCell = document.createElement('td');
    ticketCell.textContent = getLabel(
      state.settings.tickets,
      participant.ticket
    );

    const statusCell = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = `badge badge--${
      STATUS_TONES[participant.status] || 'muted'
    }`;
    badge.textContent = getLabel(
      state.settings.statuses,
      participant.status
    );
    statusCell.append(badge);

    const checkInCell = document.createElement('td');
    checkInCell.textContent = participant.checkedIn ? 'Пришёл' : '—';

    tr.append(
      lineCell,
      nameCell,
      emailCell,
      companyCell,
      ticketCell,
      statusCell,
      checkInCell
    );

    return tr;
  }

  async function confirmImport() {
    const analysis = importState.analysis;

    if (!analysis || analysis.validCount === 0 || importState.busy) {
      return;
    }

    importState.busy = true;
    els.importFile.disabled = true;
    els.importError.textContent = '';
    updateImportConfirm();

    const fileName = importState.fileName || 'CSV';
    let completed = false;

    try {
      const fresh = await window.EventFlowDB.getParticipants({
        includeArchived: true
      });
      const freshEmails = new Set(
        fresh.map((participant) =>
          window.EventFlowDB.normalizeEmail(participant.email)
        )
      );
      const hasCollision = analysis.validRows.some((row) =>
        freshEmails.has(
          window.EventFlowDB.normalizeEmail(row.participant.email)
        )
      );

      if (hasCollision) {
        importState.analysis = analyzeCsv(importState.text, fresh);
        renderImportPreview();
        els.importError.textContent =
          'Список участников изменился: появились новые дубликаты. Проверьте предпросмотр перед импортом.';
        showToast(
          'Предпросмотр обновлён: появились дубликаты по email.',
          'warning'
        );
        return;
      }

      const participants = analysis.validRows.map((row) => ({
        ...row.participant,
        id: window.EventFlowDB.createId()
      }));
      const skipped = analysis.problemCount;
      const participantWord = pluralize(participants.length, [
        'участник',
        'участника',
        'участников'
      ]);
      const rowWord = pluralize(skipped, ['строка', 'строки', 'строк']);
      const activity = window.EventFlowDB.makeActivity({
        type: 'csv-import',
        tone: 'success',
        message: `Импорт CSV: добавлено ${participants.length} ${participantWord} из ${fileName}${
          skipped ? `, пропущено ${skipped} ${rowWord}` : ''
        }`
      });

      await window.EventFlowDB.importParticipants(participants, activity);
      completed = true;
      els.importDialog.close();

      try {
        await refreshData();
      } catch (refreshError) {
        console.error(
          '[EventFlow] Импорт выполнен, но данные не обновились:',
          refreshError
        );
      }

      showToast(
        `Импортировано: ${participants.length} ${participantWord}.${
          skipped ? ` Пропущено: ${skipped} ${rowWord}.` : ''
        }`,
        'success'
      );
    } catch (error) {
      console.error('[EventFlow] Не удалось импортировать CSV:', error);

      if (error && error.name === 'ConstraintError') {
        try {
          const fresh = await window.EventFlowDB.getParticipants({
            includeArchived: true
          });
          importState.analysis = analyzeCsv(importState.text, fresh);
          renderImportPreview();
        } catch (refreshError) {
          console.error(
            '[EventFlow] Не удалось обновить предпросмотр:',
            refreshError
          );
        }

        els.importError.textContent =
          'Импорт отменён: один из email уже есть в базе. Обновите предпросмотр и повторите попытку.';
        showToast('Импорт отменён из-за дубликата email.', 'danger');
      } else {
        els.importError.textContent = `Не удалось импортировать файл. ${
          (error && error.message) || 'Попробуйте ещё раз.'
        }`;
        showToast('Не удалось выполнить импорт CSV.', 'danger');
      }
    } finally {
      importState.busy = false;

      if (!completed && els.importDialog.open) {
        els.importFile.disabled = false;
        updateImportConfirm();
      }
    }
  }

  /* ---------- Резервная копия ---------- */

  async function exportBackup() {
    if (exportBusy) {
      return;
    }

    exportBusy = true;

    try {
      const [participants, activity, settings] = await Promise.all([
        window.EventFlowDB.getParticipants({ includeArchived: true }),
        window.EventFlowDB.getActivityAll(),
        window.EventFlowDB.getSettings()
      ]);

      const exportedAt = new Date();
      const backup = {
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: exportedAt.toISOString(),
        event: settings.event,
        participants,
        activity
      };
      const fileName = buildBackupFileName(exportedAt);
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json'
      });

      downloadBlob(blob, fileName);

      try {
        await window.EventFlowDB.addActivity(
          window.EventFlowDB.makeActivity({
            type: 'backup-export',
            tone: 'brand',
            message: `Экспорт JSON: ${participants.length} ${pluralize(
              participants.length,
              ['запись', 'записи', 'записей']
            )} в ${fileName}`
          })
        );
        await refreshData();
      } catch (logError) {
        console.error(
          '[EventFlow] Копия сохранена, но запись в журнал не добавилась:',
          logError
        );
      }

      showToast(`Резервная копия сохранена: ${fileName}.`, 'success');
    } catch (error) {
      console.error('[EventFlow] Не удалось экспортировать данные:', error);
      showToast(
        `Не удалось создать резервную копию. ${describeError(error)}`,
        'danger'
      );
    } finally {
      exportBusy = false;
    }
  }

  function buildBackupFileName(date) {
    const pad = (value) => String(value).padStart(2, '0');

    return `eventflow-backup-${date.getFullYear()}-${pad(
      date.getMonth() + 1
    )}-${pad(date.getDate())}-${pad(date.getHours())}${pad(
      date.getMinutes()
    )}.json`;
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openRestoreDialog() {
    resetRestoreState();
    els.restoreDialog.showModal();
    els.restoreFile.focus();
  }

  function resetRestoreState() {
    restoreState.fileName = '';
    restoreState.analysis = null;
    restoreState.busy = false;

    if (!els) {
      return;
    }

    els.restoreFile.value = '';
    els.restoreFile.disabled = false;
    els.restoreFileName.textContent = 'Файл не выбран';
    els.restoreError.textContent = '';
    resetRestorePreview();
  }

  function resetRestorePreview() {
    els.restorePreview.hidden = true;
    els.restoreStats.hidden = false;
    els.restoreWarning.hidden = false;
    els.restoreProblemsBlock.hidden = true;
    els.restoreProblems.replaceChildren();
    els.restoreProblemsTitle.textContent = 'Проблемы в файле';
    els.restoreTotal.textContent = '0';
    els.restoreActive.textContent = '0';
    els.restoreArchived.textContent = '0';
    els.restoreActivity.textContent = '0';
    els.restoreEvent.textContent = '—';
    els.restoreExported.textContent = '—';
    els.restoreSchema.textContent = '—';
    updateRestoreConfirm();
  }

  function updateRestoreConfirm() {
    const analysis = restoreState.analysis;
    const ready = Boolean(analysis && analysis.problems.length === 0);
    const count = ready ? analysis.participants.length : 0;

    els.restoreConfirm.disabled = restoreState.busy || !ready;
    els.restoreConfirm.textContent = restoreState.busy
      ? 'Восстанавливаем…'
      : `Заменить данные (${formatNumber(count)})`;
  }

  async function handleRestoreFileChange(event) {
    const file = event.target.files && event.target.files[0];

    if (!file) {
      resetRestoreState();
      return;
    }

    restoreState.fileName = file.name;
    restoreState.analysis = null;
    els.restoreFileName.textContent = `${file.name} · ${formatFileSize(
      file.size
    )}`;
    els.restoreError.textContent = '';
    resetRestorePreview();

    if (!/\.json$/i.test(file.name)) {
      els.restoreError.textContent = 'Выберите файл с расширением .json.';
      return;
    }

    if (file.size > MAX_BACKUP_SIZE) {
      els.restoreError.textContent =
        'Файл больше 5 МБ. Проверьте, что это резервная копия EventFlow.';
      return;
    }

    els.restoreFile.disabled = true;
    els.restoreFileName.textContent = `${file.name} · ${formatFileSize(
      file.size
    )} · читаем…`;

    try {
      const text = await readFileText(file);
      const analysis = analyzeBackup(text);

      els.restoreFileName.textContent = `${file.name} · ${formatFileSize(
        file.size
      )}`;

      if (analysis.error) {
        restoreState.analysis = null;
        resetRestorePreview();
        els.restoreError.textContent = analysis.error;
        return;
      }

      restoreState.analysis = analysis;
      renderRestorePreview();
    } catch (error) {
      console.error('[EventFlow] Не удалось прочитать резервную копию:', error);
      els.restoreFileName.textContent = `${file.name} · ${formatFileSize(
        file.size
      )}`;
      resetRestorePreview();
      els.restoreError.textContent =
        (error && error.message) ||
        'Не удалось прочитать файл. Проверьте кодировку UTF-8.';
    } finally {
      els.restoreFile.disabled = false;
      // Сбрасываем нативный input, чтобы можно было выбрать тот же файл снова.
      event.target.value = '';
    }
  }

  function analyzeBackup(text) {
    let data;

    try {
      data = JSON.parse(text);
    } catch (error) {
      return {
        error:
          'Не удалось прочитать JSON. Проверьте, что выбран файл резервной копии EventFlow.'
      };
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { error: 'В файле ожидается объект резервной копии EventFlow.' };
    }

    if (data.schemaVersion !== BACKUP_SCHEMA_VERSION) {
      const version =
        data.schemaVersion === undefined
          ? 'не указана'
          : `«${shortenValue(String(data.schemaVersion), 24)}»`;

      return {
        error: `Версия схемы копии ${version} несовместима с приложением. Поддерживается schemaVersion: ${BACKUP_SCHEMA_VERSION}.`
      };
    }

    if (!Array.isArray(data.participants)) {
      return { error: 'В копии отсутствует массив участников participants.' };
    }

    if (data.activity !== undefined && !Array.isArray(data.activity)) {
      return { error: 'Поле activity должно быть массивом записей журнала.' };
    }

    if (
      data.event !== undefined &&
      data.event !== null &&
      (typeof data.event !== 'object' || Array.isArray(data.event))
    ) {
      return { error: 'Поле event должно быть объектом настроек события.' };
    }

    const tickets = (state.settings && state.settings.tickets) || [];
    const statuses = (state.settings && state.settings.statuses) || [];
    const ticketValues = new Set(tickets.map((entry) => entry.value));
    const statusValues = new Set(statuses.map((entry) => entry.value));
    const problems = [];
    const participants = [];
    const seenIds = new Set();
    const seenEmails = new Set();

    data.participants.forEach((item, index) => {
      const label = `Участник ${index + 1}`;

      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        problems.push(`${label}: ожидается объект участника.`);
        return;
      }

      const issues = [];
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      const email = window.EventFlowDB.normalizeEmail(
        typeof item.email === 'string' ? item.email : ''
      );
      const status = typeof item.status === 'string' ? item.status : '';
      const ticket = typeof item.ticket === 'string' ? item.ticket : '';
      const registeredAt = toValidIso(item.registeredAt);
      const archivedAt =
        item.archivedAt === null || item.archivedAt === undefined
          ? null
          : toValidIso(item.archivedAt);

      if (!id) {
        issues.push('нет идентификатора id');
      } else if (seenIds.has(id)) {
        issues.push(`повторяется id «${shortenValue(id, 36)}»`);
      }

      if (!name) {
        issues.push('не указано имя');
      }

      if (!email) {
        issues.push('не указан email');
      } else if (!EMAIL_PATTERN.test(email)) {
        issues.push(`некорректный email «${shortenValue(email)}»`);
      } else if (seenEmails.has(email)) {
        issues.push(`повторяется email «${shortenValue(email)}»`);
      }

      if (!statusValues.has(status)) {
        issues.push(`недопустимый статус «${shortenValue(status)}»`);
      }

      if (!ticketValues.has(ticket)) {
        issues.push(`недопустимый тип билета «${shortenValue(ticket)}»`);
      }

      if (typeof item.checkedIn !== 'boolean') {
        issues.push('поле checkedIn должно быть true или false');
      } else if (item.checkedIn && status !== 'confirmed') {
        issues.push('приход отмечен у неподтверждённого участника');
      }

      if (!registeredAt) {
        issues.push('некорректная дата регистрации registeredAt');
      }

      if (
        item.archivedAt !== null &&
        item.archivedAt !== undefined &&
        !archivedAt
      ) {
        issues.push('некорректная дата архивации archivedAt');
      }

      if (issues.length > 0) {
        problems.push(`${label}: ${issues.join('; ')}.`);
        return;
      }

      seenIds.add(id);
      seenEmails.add(email);
      participants.push({
        id,
        name,
        email,
        company: typeof item.company === 'string' ? item.company.trim() : '',
        ticket,
        status,
        checkedIn: status === 'confirmed' ? item.checkedIn : false,
        registeredAt,
        archivedAt
      });
    });

    const activity = [];
    const seenActivityIds = new Set();

    (data.activity || []).forEach((item, index) => {
      const label = `Запись журнала ${index + 1}`;

      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        problems.push(`${label}: ожидается объект записи.`);
        return;
      }

      const issues = [];
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      const createdAt = toValidIso(item.createdAt);
      const message =
        typeof item.message === 'string' ? item.message.trim() : '';

      if (!id) {
        issues.push('нет идентификатора id');
      } else if (seenActivityIds.has(id)) {
        issues.push(`повторяется id «${shortenValue(id, 36)}»`);
      }

      if (!createdAt) {
        issues.push('некорректная дата createdAt');
      }

      if (!message) {
        issues.push('пустое сообщение');
      }

      if (issues.length > 0) {
        problems.push(`${label}: ${issues.join('; ')}.`);
        return;
      }

      seenActivityIds.add(id);
      activity.push({
        id,
        type: typeof item.type === 'string' && item.type ? item.type : 'restore',
        message,
        tone: typeof item.tone === 'string' && item.tone ? item.tone : 'brand',
        participantId:
          typeof item.participantId === 'string' ? item.participantId : null,
        createdAt
      });
    });

    let event = null;

    if (data.event && typeof data.event === 'object') {
      const name =
        typeof data.event.name === 'string' ? data.event.name.trim() : '';

      if (!name) {
        problems.push('Событие: не указано название name.');
      } else {
        const current = (state.settings && state.settings.event) || {};
        const capacity = Number(data.event.capacity);
        event = {
          name,
          venue:
            typeof data.event.venue === 'string'
              ? data.event.venue
              : current.venue || '',
          capacity: Number.isFinite(capacity)
            ? capacity
            : current.capacity || 0
        };
      }
    }

    const activeCount = participants.filter(
      (participant) => !participant.archivedAt
    ).length;

    return {
      problems,
      participants,
      activity,
      event,
      exportedAt: toValidIso(data.exportedAt),
      schemaVersion: data.schemaVersion,
      activeCount,
      archivedCount: participants.length - activeCount
    };
  }

  function toValidIso(value) {
    if (value === null || value === undefined) {
      return null;
    }

    const text = String(value).trim();

    if (!text) {
      return null;
    }

    const date = new Date(text);

    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  function renderRestorePreview() {
    const analysis = restoreState.analysis;

    if (!analysis) {
      resetRestorePreview();
      return;
    }

    const problems = analysis.problems || [];
    const hasProblems = problems.length > 0;

    els.restorePreview.hidden = false;
    els.restoreStats.hidden = hasProblems;
    els.restoreWarning.hidden = hasProblems;
    els.restoreProblemsBlock.hidden = !hasProblems;
    els.restoreProblemsTitle.textContent = `Проблемы в файле (${formatNumber(
      problems.length
    )})`;
    els.restoreProblems.replaceChildren(
      ...problems.slice(0, MAX_RESTORE_PROBLEMS_SHOWN).map(buildRestoreProblem)
    );

    if (problems.length > MAX_RESTORE_PROBLEMS_SHOWN) {
      els.restoreProblems.append(
        buildRestoreProblem(
          `И ещё проблем: ${formatNumber(
            problems.length - MAX_RESTORE_PROBLEMS_SHOWN
          )}.`
        )
      );
    }

    els.restoreTotal.textContent = formatNumber(analysis.participants.length);
    els.restoreActive.textContent = formatNumber(analysis.activeCount);
    els.restoreArchived.textContent = formatNumber(analysis.archivedCount);
    els.restoreActivity.textContent = formatNumber(analysis.activity.length);
    els.restoreEvent.textContent = analysis.event
      ? analysis.event.name
      : 'останется текущее';
    els.restoreExported.textContent = analysis.exportedAt
      ? formatDate(analysis.exportedAt)
      : 'не указано';
    els.restoreSchema.textContent = String(analysis.schemaVersion);
    els.restoreError.textContent = hasProblems
      ? 'Копию нельзя восстановить: исправьте файл или выберите другую копию.'
      : '';

    updateRestoreConfirm();
  }

  function buildRestoreProblem(text) {
    const item = document.createElement('li');
    item.className = 'import-issue import-issue--error import-issue--single';

    const body = document.createElement('span');
    body.className = 'import-issue__body';

    const kind = document.createElement('span');
    kind.className = 'import-issue__kind';
    kind.textContent = 'Ошибка';

    const message = document.createElement('span');
    message.className = 'import-issue__text';
    message.textContent = text;

    body.append(kind, message);
    item.append(body);
    return item;
  }

  async function confirmRestore() {
    const analysis = restoreState.analysis;

    if (!analysis || analysis.problems.length > 0 || restoreState.busy) {
      return;
    }

    restoreState.busy = true;
    els.restoreFile.disabled = true;
    els.restoreError.textContent = '';
    updateRestoreConfirm();

    const fileName = restoreState.fileName || 'JSON';
    let completed = false;

    try {
      const record = window.EventFlowDB.makeActivity({
        type: 'backup-restore',
        tone: 'brand',
        message: `Восстановление копии ${fileName}: ${
          analysis.participants.length
        } ${pluralize(analysis.participants.length, [
          'участник',
          'участника',
          'участников'
        ])}, ${analysis.activity.length} ${pluralize(analysis.activity.length, [
          'запись',
          'записи',
          'записей'
        ])} журнала`
      });

      await window.EventFlowDB.replaceAllData({
        participants: analysis.participants,
        activity: [...analysis.activity, record],
        event: analysis.event
      });

      completed = true;
      els.restoreDialog.close();

      try {
        await loadData();
      } catch (renderError) {
        console.error(
          '[EventFlow] Данные восстановлены, но интерфейс не обновился:',
          renderError
        );
      }

      showToast(
        `Данные восстановлены: ${analysis.participants.length} ${pluralize(
          analysis.participants.length,
          ['участник', 'участника', 'участников']
        )}, ${analysis.activity.length} ${pluralize(
          analysis.activity.length,
          ['запись', 'записи', 'записей']
        )} журнала.`,
        'success'
      );
    } catch (error) {
      console.error('[EventFlow] Не удалось восстановить копию:', error);

      if (error && error.name === 'ConstraintError') {
        els.restoreError.textContent =
          'Не удалось восстановить копию: в файле повторяются email или id. База не изменена.';
      } else {
        els.restoreError.textContent = `Не удалось восстановить копию. ${describeError(
          error
        )} База не изменена.`;
      }

      showToast('Восстановление копии не выполнено.', 'danger');
    } finally {
      restoreState.busy = false;

      if (!completed && els.restoreDialog.open) {
        els.restoreFile.disabled = false;
        updateRestoreConfirm();
      }
    }
  }

  /* ---------- Вспомогательные функции ---------- */

  function getLabel(dictionary, value) {
    if (!Array.isArray(dictionary)) {
      return String(value || '');
    }
    const match = dictionary.find((entry) => entry.value === value);
    return match ? match.label : String(value || '');
  }

  function isAllowedValue(dictionary, value) {
    return (
      Array.isArray(dictionary) &&
      dictionary.some((entry) => entry.value === value)
    );
  }

  function getInitials(name) {
    const words = String(name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    if (words.length === 0) {
      return '?';
    }

    return words
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join('');
  }

  function formatDate(isoString) {
    if (!isoString) {
      return '—';
    }

    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return '—';
    }

    return dateTimeFormatter.format(date);
  }

  function formatNumber(value) {
    return new Intl.NumberFormat('ru-RU').format(value);
  }

  function formatFileSize(bytes) {
    const size = Number(bytes) || 0;

    if (size < 1024) {
      return `${formatNumber(size)} Б`;
    }

    if (size < 1024 * 1024) {
      return `${new Intl.NumberFormat('ru-RU', {
        maximumFractionDigits: 1
      }).format(size / 1024)} КБ`;
    }

    return `${new Intl.NumberFormat('ru-RU', {
      maximumFractionDigits: 1
    }).format(size / (1024 * 1024))} МБ`;
  }

  function shortenValue(value, maxLength = 60) {
    const text = String(value || '');

    return text.length > maxLength
      ? `${text.slice(0, maxLength)}…`
      : text;
  }

  function pluralize(count, forms) {
    const value = Math.abs(Number(count) || 0);
    const lastTwo = value % 100;
    const last = value % 10;

    if (lastTwo > 10 && lastTwo < 20) {
      return forms[2];
    }

    if (last === 1) {
      return forms[0];
    }

    if (last >= 2 && last <= 4) {
      return forms[1];
    }

    return forms[2];
  }

  function showToast(message, tone, options = {}) {
    const toast = document.createElement('div');
    toast.className = `toast toast--${tone || 'info'}`;

    const text = document.createElement('span');
    text.className = 'toast__text';
    text.textContent = message;
    toast.append(text);

    let timeoutId = null;

    if (options.action) {
      const actionButton = document.createElement('button');
      actionButton.type = 'button';
      actionButton.className = 'toast__action';
      actionButton.textContent = options.action.label;
      actionButton.addEventListener('click', () => {
        window.clearTimeout(timeoutId);
        toast.remove();
        options.action.onClick();
      });
      toast.append(actionButton);
    }

    els.toastRegion.append(toast);

    while (els.toastRegion.children.length > 3) {
      els.toastRegion.firstElementChild.remove();
    }

    timeoutId = window.setTimeout(
      () => toast.remove(),
      options.action ? 9000 : 4200
    );
  }

  function describeError(error) {
    if (!error) {
      return 'Неизвестная ошибка. Попробуйте перезагрузить страницу.';
    }

    if (error.name === 'SecurityError') {
      return 'Браузер запретил доступ к локальному хранилищу. Откройте приложение через локальный HTTP-сервер.';
    }

    if (error.name === 'VersionError') {
      return 'В браузере уже есть база данных другой версии. Закройте другие вкладки EventFlow и обновите страницу.';
    }

    if (error.name === 'QuotaExceededError') {
      return 'В браузере недостаточно места для локальной базы. Освободите место и повторите попытку.';
    }

    return error.message || 'Не удалось открыть локальную базу данных.';
  }
})();
