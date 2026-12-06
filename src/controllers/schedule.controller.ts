import {
  applyMyWeeklyTemplate,
  getMonthSchedules,
  getMyWeeklyTemplate,
  upsertMyDailySchedule,
} from '../services/schedule.service';
import { asyncHandler } from '../utils/asyncHandler';
import { parseBoolean, parseDate, parseHours, parseMonth, parseWeeklyTemplates } from '../utils/input';
import { authUserId, bodyObject, memberRoomId, queryValue } from './helpers';

export const getSchedules = asyncHandler(async (req, res) => {
  const month = parseMonth(queryValue(req, 'month'), 'month');
  res.json(await getMonthSchedules(memberRoomId(req), month));
});

export const getWeeklyTemplate = asyncHandler(async (req, res) => {
  res.json(await getMyWeeklyTemplate(memberRoomId(req), authUserId(req)));
});

export const putWeeklyTemplate = asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  const input = {
    templates: parseWeeklyTemplates(body.templates, 'templates'),
    month: body.month === undefined ? undefined : parseMonth(body.month, 'month'),
    forceOverwrite: parseBoolean(body.forceOverwrite, 'forceOverwrite', false),
  };
  res.json(await applyMyWeeklyTemplate(memberRoomId(req), authUserId(req), input));
});

export const putDailySchedule = asyncHandler(async (req, res) => {
  const date = parseDate(req.params.date, 'date');
  const body = bodyObject(req);
  const hours = parseHours(body.unavailableHours, 'unavailableHours');
  res.json(await upsertMyDailySchedule(memberRoomId(req), authUserId(req), date, hours));
});
