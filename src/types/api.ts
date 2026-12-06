/**
 * API 응답 타입 (camelCase).
 * client/src/types/api.ts 와 항상 같은 내용으로 유지한다.
 */
import type { UserType } from './auth';

export interface ProfileDto {
  id: string;
  email: string | null;
  name: string;
  avatar: string | null;
  provider: string;
  userType: UserType;
}

export interface RoomDto {
  id: string;
  /** 8자리 초대 코드 (예: K7Q2M9XD). 링크: <client>/join/<inviteCode> */
  inviteCode: string;
  title: string;
  targetMonth: string;
  /** 방장(주최자) */
  ownerId: string;
  /** 최대 인원. null = 제한 없음 */
  maxMembers: number | null;
  createdAt: string;
}

export interface RoomSummaryDto extends RoomDto {
  memberCount: number;
  joinedAt: string;
}

export interface RoomMemberDto {
  id: string;
  /** 이 방에서 보이는 이름 = nickname ?? profileName */
  name: string;
  /** 이 방에서만 쓰는 이름. null 이면 기본 이름(profileName) */
  nickname: string | null;
  /** 계정의 기본 이름 (profiles.name) */
  profileName: string;
  avatar: string | null;
  joinedAt: string;
}

/** 방장이 확정한 일정: date 의 [startHour, endHour) */
export interface ConfirmationDto {
  id: string;
  date: string;
  startHour: number;
  /** 끝 시각 (미포함, 1~24) */
  endHour: number;
  note: string | null;
  createdBy: string;
  createdAt: string;
}

export interface RoomDetailDto extends RoomDto {
  members: RoomMemberDto[];
  confirmations: ConfirmationDto[];
}

export interface DailyScheduleDto {
  userId: string;
  date: string;
  unavailableHours: number[];
  isOverridden: boolean;
  updatedAt: string;
}

export interface DaySummaryDto {
  date: string;
  /** 모든 멤버가 가능한 시각 (달력 아래 "8시~10시" 표시용) */
  availableHours: number[];
  /** 공통 가능 시각이 하나도 없으면 true (달력의 회색 원) */
  allUnavailable: boolean;
  /** 그날 일정이 저장된 멤버 수 (일정이 없는 멤버는 종일 가능으로 계산) */
  filledMemberCount: number;
}

export interface MonthScheduleDto {
  month: string;
  members: RoomMemberDto[];
  schedules: DailyScheduleDto[];
  days: DaySummaryDto[];
}

export interface WeeklyTemplateDayDto {
  /** 0=월 ... 6=일 */
  dayOfWeek: number;
  unavailableHours: number[];
}

export interface WeeklyTemplateDto {
  templates: WeeklyTemplateDayDto[];
}

export interface ApplyWeeklyTemplateResultDto {
  targetMonth: string;
  templateCount: number;
  appliedCount: number;
  /** 수동 수정(isOverridden)이라 건너뛴 날짜 수 */
  protectedCount: number;
}

export interface CommentDto {
  id: string;
  roomId: string;
  userId: string;
  authorName: string;
  date: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}
