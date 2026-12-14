/**
 * EventFlow — слой IndexedDB.
 *
 * Схема v1 (по AGENTS.md):
 *   participants — ключ id (UUID, без автоинкремента),
 *                  индексы email (unique), status, registeredAt, archivedAt;
 *   settings     — ключ key;
 *   activity     — ключ id, индекс createdAt.
 *
 * Миграции: база открывается с версией 1. Хранилища создаются только если их
 * ещё нет, поэтому повторный upgrade не ломает существующие данные. При
 * повышении версии в onupgradeneeded нужно добавлять новые шаги по oldVersion,
 * не удаляя существующие хранилища.
 *
 * Стартовые настройки события дублируют data/event-settings.json (файл данных
 * доступен только для чтения). При изменении справочника обновите значения ниже.
 */

(function () {
  'use strict';

  const DB_NAME = 'eventflow-db';
  const DB_VERSION = 1;

  const DEFAULT_SETTINGS = {
    event: {
      name: 'Практикум «Продукты с ИИ»',
      venue: 'Лекторий «Практикум»',
      capacity: 120
    },
    statuses: [
      { value: 'new', label: 'Новый' },
      { value: 'confirmed', label: 'Подтверждён' },
      { value: 'waitlist', label: 'Лист ожидания' },
      { value: 'cancelled', label: 'Отменён' }
    ],
    tickets: [
      { value: 'standard', label: 'Стандартный' },
      { value: 'business', label: 'Бизнес' },
      { value: 'vip', label: 'VIP' }
    ]
  };

  let dbPromise = null;

  function requestToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function seedSettings(transaction) {
    const store = transaction.objectStore('settings');
    const request = store.get('event');

    request.onsuccess = () => {
      if (request.result) {
        return;
      }

      store.put({ key: 'event', value: DEFAULT_SETTINGS.event });
      store.put({ key: 'statuses', value: DEFAULT_SETTINGS.statuses });
      store.put({ key: 'tickets', value: DEFAULT_SETTINGS.tickets });
    };
  }

  function upgradeDatabase(db, transaction) {
    if (!db.objectStoreNames.contains('participants')) {
      const participants = db.createObjectStore('participants', { keyPath: 'id' });
      participants.createIndex('email', 'email', { unique: true });
      participants.createIndex('status', 'status', { unique: false });
      participants.createIndex('registeredAt', 'registeredAt', { unique: false });
      participants.createIndex('archivedAt', 'archivedAt', { unique: false });
    }

    if (!db.objectStoreNames.contains('settings')) {
      db.createObjectStore('settings', { keyPath: 'key' });
    }

    if (!db.objectStoreNames.contains('activity')) {
      const activity = db.createObjectStore('activity', { keyPath: 'id' });
      activity.createIndex('createdAt', 'createdAt', { unique: false });
    }

    seedSettings(transaction);
  }

  function openDatabase() {
    if (dbPromise) {
      return dbPromise;
    }

    if (!('indexedDB' in window)) {
      return Promise.reject(new Error('Браузер не поддерживает IndexedDB.'));
    }

    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        upgradeDatabase(request.result, request.transaction);
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        reject(request.error || new Error('Не удалось открыть базу данных.'));
      };

      request.onblocked = () => {
        dbPromise = null;
        reject(
          new Error(
            'База данных открыта в другой вкладке. Закройте другие вкладки EventFlow и повторите попытку.'
          )
        );
      };
    });

    return dbPromise;
  }

  async function getSettings() {
    const db = await openDatabase();
    const transaction = db.transaction('settings', 'readonly');
    const records = await requestToPromise(
      transaction.objectStore('settings').getAll()
    );

    const values = new Map();
    records.forEach((record) => values.set(record.key, record.value));

    return {
      event: values.get('event') || DEFAULT_SETTINGS.event,
      statuses: values.get('statuses') || DEFAULT_SETTINGS.statuses,
      tickets: values.get('tickets') || DEFAULT_SETTINGS.tickets
    };
  }

  async function getParticipants({ includeArchived = false } = {}) {
    const db = await openDatabase();
    const transaction = db.transaction('participants', 'readonly');
    const records = await requestToPromise(
      transaction.objectStore('participants').getAll()
    );

    return includeArchived
      ? records
      : records.filter((participant) => !participant.archivedAt);
  }

  async function getActivity(limit = 8) {
    const db = await openDatabase();
    const transaction = db.transaction('activity', 'readonly');
    const records = await requestToPromise(
      transaction.objectStore('activity').getAll()
    );

    return records
      .slice()
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, limit);
  }

  async function getActivityAll() {
    const db = await openDatabase();
    const transaction = db.transaction('activity', 'readonly');
    const records = await requestToPromise(
      transaction.objectStore('activity').getAll()
    );

    return records
      .slice()
      .sort((a, b) =>
        String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      );
  }

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }

    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (symbol) => {
      const random = (Math.random() * 16) | 0;
      const value = symbol === 'x' ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    });
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function makeActivity({ type, message, tone = 'brand', participantId = null }) {
    return {
      id: createId(),
      type,
      message,
      tone,
      participantId,
      createdAt: new Date().toISOString()
    };
  }

  function transactionDone(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error || new Error('Не удалось выполнить транзакцию.'));
      transaction.onabort = () =>
        reject(transaction.error || new Error('Транзакция отменена.'));
    });
  }

  async function findParticipantByEmail(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) {
      return null;
    }

    const db = await openDatabase();
    const transaction = db.transaction('participants', 'readonly');
    const request = transaction
      .objectStore('participants')
      .index('email')
      .get(normalized);

    return (await requestToPromise(request)) || null;
  }

  async function saveParticipantWithActivity(participant, activity) {
    const db = await openDatabase();
    const transaction = db.transaction(['participants', 'activity'], 'readwrite');
    const done = transactionDone(transaction);
    const record = { ...participant, email: normalizeEmail(participant.email) };

    const results = await Promise.allSettled([
      requestToPromise(transaction.objectStore('participants').put(record)),
      activity
        ? requestToPromise(transaction.objectStore('activity').put(activity))
        : Promise.resolve()
    ]);

    const failure = results.find((result) => result.status === 'rejected');

    try {
      await done;
    } catch (error) {
      if (!failure) {
        throw error;
      }
    }

    if (failure) {
      throw failure.reason;
    }

    return record;
  }

  async function updateParticipant(id, updater, activity) {
    const db = await openDatabase();
    const transaction = db.transaction(['participants', 'activity'], 'readwrite');
    const done = transactionDone(transaction);
    const store = transaction.objectStore('participants');
    const activityStore = transaction.objectStore('activity');
    let updated = null;
    let failureReason = null;

    const getRequest = store.get(id);
    getRequest.onsuccess = () => {
      const current = getRequest.result;
      if (!current) {
        failureReason = new Error('Участник не найден.');
        transaction.abort();
        return;
      }

      const next = updater(current);
      if (!next) {
        failureReason = new Error('Это изменение недоступно для текущего статуса участника.');
        transaction.abort();
        return;
      }

      updated = { ...next, email: normalizeEmail(next.email) };
      store.put(updated);
      if (activity) {
        activityStore.put(activity);
      }
    };

    try {
      await done;
    } catch (error) {
      throw failureReason || error;
    }

    return updated;
  }

  function setArchivedAt(id, archivedAt, activity) {
    return updateParticipant(
      id,
      (current) => ({ ...current, archivedAt }),
      activity
    );
  }

  function setCheckedIn(id, checkedIn, activity) {
    return updateParticipant(
      id,
      (current) => {
        if (checkedIn && current.status !== 'confirmed') {
          return null;
        }
        return { ...current, checkedIn: Boolean(checkedIn) };
      },
      activity
    );
  }

  async function importParticipants(participants, activity) {
    const db = await openDatabase();
    const transaction = db.transaction(['participants', 'activity'], 'readwrite');
    const done = transactionDone(transaction);
    const store = transaction.objectStore('participants');
    const activityStore = transaction.objectStore('activity');

    const results = await Promise.allSettled([
      ...participants.map((participant) =>
        requestToPromise(
          store.put({ ...participant, email: normalizeEmail(participant.email) })
        )
      ),
      activity
        ? requestToPromise(activityStore.put(activity))
        : Promise.resolve()
    ]);

    const failure = results.find((result) => result.status === 'rejected');

    try {
      await done;
    } catch (error) {
      if (!failure) {
        throw error;
      }
    }

    if (failure) {
      throw failure.reason;
    }

    return participants.length;
  }

  async function addActivity(activity) {
    const db = await openDatabase();
    const transaction = db.transaction('activity', 'readwrite');
    const done = transactionDone(transaction);
    const [result] = await Promise.allSettled([
      requestToPromise(transaction.objectStore('activity').put(activity))
    ]);

    try {
      await done;
    } catch (error) {
      if (result.status !== 'rejected') {
        throw error;
      }
    }

    if (result.status === 'rejected') {
      throw result.reason;
    }

    return activity;
  }

  async function replaceAllData({
    participants = [],
    activity = [],
    event = null
  } = {}) {
    const db = await openDatabase();
    const transaction = db.transaction(
      ['participants', 'activity', 'settings'],
      'readwrite'
    );
    const done = transactionDone(transaction);
    const participantStore = transaction.objectStore('participants');
    const activityStore = transaction.objectStore('activity');
    const settingsStore = transaction.objectStore('settings');

    const requests = [participantStore.clear(), activityStore.clear()];

    participants.forEach((participant) => {
      requests.push(
        participantStore.put({
          ...participant,
          email: normalizeEmail(participant.email)
        })
      );
    });

    activity.forEach((record) => {
      requests.push(activityStore.put(record));
    });

    if (event) {
      requests.push(settingsStore.put({ key: 'event', value: event }));
    }

    const results = await Promise.allSettled(
      requests.map((request) => requestToPromise(request))
    );
    const failure = results.find((result) => result.status === 'rejected');

    try {
      await done;
    } catch (error) {
      if (!failure) {
        throw error;
      }
    }

    if (failure) {
      throw failure.reason;
    }

    return {
      participants: participants.length,
      activity: activity.length
    };
  }

  window.EventFlowDB = Object.freeze({
    openDatabase,
    getSettings,
    getParticipants,
    getActivity,
    getActivityAll,
    findParticipantByEmail,
    saveParticipantWithActivity,
    updateParticipant,
    setArchivedAt,
    setCheckedIn,
    importParticipants,
    addActivity,
    replaceAllData,
    createId,
    normalizeEmail,
    makeActivity,
    DB_NAME,
    DB_VERSION,
    DEFAULT_SETTINGS
  });
})();
