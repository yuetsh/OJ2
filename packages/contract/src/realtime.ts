/**
 * 三条 WebSocket 通道上来回的每一种 JSON 帧。HTTP 的形状在各领域文件里，这里是推送那一半。
 *
 * 只有类型、没有 zod：服务端发的帧是自己刚拼出来的（`satisfies` 一下就够），浏览器收到的
 * 不校验（和 HTTP 出参同一个理由，见 apps/web/CLAUDE.md）；客户端发上来的不可信，服务端
 * 逐个字段自己判，不靠这里的类型。
 *
 * 三条通道：
 * - `/ws/submissions`：判题进度、流程图评分进度、成就解锁。客户端 subscribe 一条提交认领它
 * - `/ws/config`：站点配置广播；学生还挂一个本班 topic，收老师改了这节课的题
 * - `/ws/collab`：课堂求助与协作。控制面是这里的 JSON，Yjs 的 update / awareness 走二进制帧
 */
import type { AchievementNotification } from './achievement'
import type { FlowchartUpdate } from './flowchart'
import type { ProblemLanguage } from './language'
import type { SubmissionUpdate } from './submission'
import type { LessonUpdate, TaskBoardCell } from './task'

// ---------------------------------------------------------------- 三条通道都有

/** 心跳。服务端原样回 timestamp，不查库 */
export interface WsPing {
  type: 'ping'
  timestamp: number
}

export interface WsPong {
  type: 'pong'
  timestamp?: unknown
}

/** 客户端发错了东西、或者服务端处理出错。message 是给人看的中文（collab）或英文（另两条，前端不显示） */
export interface WsError {
  type: 'error'
  message: string
}

/**
 * 会话没了，服务端紧接着会断开连接：
 * - `session-ended`：这张会话登出了 / 到期了 → 弹登录框
 * - `account-disabled`：账号被禁用或改了密码 → 不弹登录框（登进去还是被拒），提示找老师
 */
export type SessionRevokedReason = 'session-ended' | 'account-disabled'

export interface WsForceLogout {
  type: 'force_logout'
  reason: SessionRevokedReason
}

/** 协议层的帧，前端 BaseWebSocket 自己吃掉，不进业务 handler */
export type WsProtocolFrame = WsPong | WsForceLogout

// ---------------------------------------------------------------- /ws/submissions

export interface SubmissionSubscribe {
  type: 'subscribe'
  submissionId: string
}

/** 解锁了成就 / 专题奖章。走的是用户 topic，和判题进度同一条连接 */
export interface AchievementUnlocked {
  type: 'achievement_unlocked'
  achievements: AchievementNotification[]
}

export type SubmissionChannelFrame = SubmissionUpdate | FlowchartUpdate | AchievementUnlocked | WsError

export type SubmissionChannelClientFrame = WsPing | SubmissionSubscribe

// ---------------------------------------------------------------- /ws/config

/** 超管改了站点配置，所有开着页面的人立刻生效。value 就是那一项配置的新值 */
export interface ConfigUpdate {
  type: 'config_update'
  key: string
  value: unknown
}

/** 单向广播：客户端只发心跳 */
export type ConfigChannelFrame = ConfigUpdate | LessonUpdate | WsError

// ---------------------------------------------------------------- /ws/collab

/**
 * 协作支持的语言。去掉 Flowchart —— 流程图题没有代码编辑器，求助入口本身就是隐藏的。
 * Java / JavaScript / Golang 判题已经不认了，留着是因为编辑器还能选（老题的语言列表）
 */
export const COLLAB_LANGUAGES = ['C', 'C++', 'Python', 'Java', 'JavaScript', 'Golang', 'SQL'] as const

export type CollabLanguage = (typeof COLLAB_LANGUAGES)[number]

/** 学生这道题最后一次代码提交，和课堂任务格子的 latest 同形（前端用同一个 errorKind 归类） */
export type CollabLatest = NonNullable<TaskBoardCell['latest']>

/** 老师面板上的一条求助 */
export interface CollabRequestItem {
  studentId: number
  studentName: string
  className: string | null
  /** 题目的展示号（problem._id） */
  problemId: string
  problemTitle: string
  /** 没交过为 null。判完新的一次会刷新 */
  latest: CollabLatest | null
  /** 举手时刻，毫秒时间戳 */
  createdAt: number
  status: 'pending' | 'active'
  teacherName: string | null
}

/** 老师端：求助队列的全量列表，队列一变就整份重发 */
export interface CollabRequests {
  type: 'requests'
  list: CollabRequestItem[]
}

/** 学生端：自己这条求助现在怎么样了 */
export type CollabHelpStatus =
  | { type: 'help_status'; status: 'pending'; queueAhead: number }
  | { type: 'help_status'; status: 'active'; teacherName: string }
  | { type: 'help_status'; status: 'cancelled' }
  | { type: 'help_status'; status: 'no_teacher' }
  /** 同一道题好几个人举手，老师全班讲完了一次放下 */
  | { type: 'help_status'; status: 'dismissed'; teacherName: string; problemId: string }

/** 对面是谁。教师端收到的多带学生的 id 和班级：协作条要按 id 找他举手多久了，「帮完了」要回哪个班的任务页 */
export type CollabPeer = { name: string; role: 'teacher' } | { name: string; role: 'student'; id: number; className: string | null }

/** 房间开了，两端各收一条（peer 是对面）。`peek` 是老师主动去看，学生没举手 */
export interface CollabRoomOpen {
  type: 'room_open'
  mode: 'help' | 'peek'
  peer: CollabPeer
  problemId: string
  language: CollabLanguage
}

/** 协作期间学生换了语言，只发给教师端 */
export interface CollabRoomLanguage {
  type: 'room_language'
  language: CollabLanguage
}

/**
 * 房间关了。发起方和对面收到的 reason 不同：自己干的是 `done` / `self_left`，
 * 对面才是 `peer_left` / `peer_offline`
 */
export interface CollabRoomClosed {
  type: 'room_closed'
  reason: 'done' | 'self_left' | 'peer_left' | 'peer_offline'
}

export type CollabFrame = CollabRequests | CollabHelpStatus | CollabRoomOpen | CollabRoomLanguage | CollabRoomClosed | WsError

/**
 * 客户端发上来的。服务端不信这里的类型，逐个字段自己判。language 发的是编辑器当前的语言，
 * 服务端认不出来的（Flowchart 之类）按 C 处理
 */
export type CollabClientFrame =
  | WsPing
  | { type: 'help_request'; problemId: string; language: ProblemLanguage }
  | { type: 'help_language'; language: ProblemLanguage }
  | { type: 'help_cancel' }
  | { type: 'accept'; studentId: number }
  | { type: 'reject'; studentId: number }
  | { type: 'peek'; studentId: number }
  | { type: 'dismiss'; problemId: string }
  /** 学生开着哪道题、用什么语言（null = 离开了）—— 老师「看一眼」要知道他在不在这道题上 */
  | { type: 'presence'; problemId: string | null; language: ProblemLanguage }
  /** `left`：只是离开了这道题的页面，求助退回排队；`done`：点了「帮完了 / 看完了」 */
  | { type: 'leave'; reason: 'done' | 'left' }
