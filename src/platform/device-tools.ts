import {
  createDeviceToolRegistry,
  type DeviceActionResult,
  type DeviceTool,
  type DeviceToolHandlers,
} from '@/core/device-tools';
import { mailtoUrl } from '@/utils/safe-url';

import { calendarReader } from './calendar';
import { contactsReader } from './contacts';
import { openAppAction } from './linking';
import { telephony } from './telephony';

/**
 * Concrete device-tool handlers — the ONLY place the device-tool registry
 * meets platform capabilities (AGENTS.md wrapper hygiene). Reads check the
 * OS permission at call time so a revoked grant fails the tool instead of
 * silently returning empty. Writes/actions run only after the
 * in-conversation approval card; dial/compose then hand off to the OS
 * composer or dialer without a second dialog, and the direct SMS/call tools
 * exist only where the telephony wrapper supports them.
 */
export function buildDeviceTools(): DeviceTool[] {
  const requireCalendar = async () => {
    const state = await calendarReader.getPermissionStatus();
    if (state !== 'granted') {
      throw new Error('calendar permission not granted on the device');
    }
  };
  const requireContacts = async () => {
    const state = await contactsReader.getPermissionStatus();
    if (state !== 'granted') {
      throw new Error('contacts permission not granted on the device');
    }
  };
  const requireTelephony = async (kind: 'sms' | 'call') => {
    let state = await telephony.getPermissionStatus(kind);
    if (state === 'undetermined') {
      state = await telephony.requestPermissions(kind);
    }
    if (state !== 'granted') {
      throw new Error(`${kind} permission not granted on the device`);
    }
  };
  const action = (url: string): Promise<DeviceActionResult> =>
    openAppAction(url).then(status => ({ status }));

  const handlers: DeviceToolHandlers = {
    listEvents: async ({ days }) => {
      await requireCalendar();
      const now = new Date();
      const end = new Date(now.getTime() + (days ?? 7) * 86_400_000);
      const calendars = await calendarReader.getReadableCalendars();
      return calendarReader.listEvents(
        calendars.map(calendar => calendar.id),
        now,
        end,
      );
    },
    createEvent: async input => {
      await requireCalendar();
      return calendarReader.createEvent(input);
    },
    updateEvent: async input => {
      await requireCalendar();
      return calendarReader.updateEvent(input);
    },
    deleteEvent: async ({ id }) => {
      await requireCalendar();
      return calendarReader.deleteEvent(id);
    },
    searchContacts: async ({ query, limit }) => {
      await requireContacts();
      const cards = await contactsReader.listContacts();
      const needle = (query ?? '').trim().toLowerCase();
      const matched = needle
        ? cards.filter(card => card.name.toLowerCase().includes(needle))
        : cards;
      return matched.slice(0, limit ?? 20);
    },
    dial: ({ number }) => action(`tel:${encodeURIComponent(number)}`),
    composeSms: ({ number, body }) =>
      action(`sms:${encodeURIComponent(number)}${body ? `?body=${encodeURIComponent(body)}` : ''}`),
    composeMail: input => action(mailtoUrl(input)),
    ...(telephony.supported
      ? {
          readSms: async (input: { query?: string; limit?: number }) => {
            await requireTelephony('sms');
            return telephony.readSms(input);
          },
          sendSms: async (input: { number: string; body: string }) => {
            await requireTelephony('sms');
            return telephony.sendSms(input);
          },
          call: async (input: { number: string }) => {
            await requireTelephony('call');
            return telephony.call(input);
          },
        }
      : {}),
  };
  return createDeviceToolRegistry(handlers);
}
