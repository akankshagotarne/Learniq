export interface User {
  _id: string;
  name: string;
  /** optional: a student may register with a phone number only */
  email?: string;
  role: 'student' | 'teacher' | 'admin';
  phone?: string;
  /** teachers: PENDING until an administrator approves (undefined on legacy accounts - use isApproved) */
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  /** an admin chose a temporary password: the account must set its own before anything else works */
  mustChangePassword?: boolean;
  approvedAt?: string;
  reviewNote?: string;
  avatar?: string;
  isActive: boolean;
  isApproved: boolean;
  /** 1-10 = Standard 1-10, 99 = "Others" (see constants/standards.ts); display with standardLabel() */
  currentStandard?: number;
  subjects?: string[];
  standards?: number[];
  bio?: string;
  experience?: string;
  qualification?: string;
  points?: number;
  badges?: Badge[];
  streak?: number;
  lastLogin?: string;
  createdAt: string;
}

export interface Course {
  _id: string;
  title: string;
  description: string;
  subject: string;
  standard: number;
  teacher: User;
  thumbnail?: string;
  totalLectures: number;
  duration: string;
  rating: number;
  totalRatings: number;
  enrolledCount: number;
  isFree: boolean;
  price: number;
  isActive: boolean;
  tags: string[];
  language: string;
  level: string;
  syllabus?: string[];
  notesUrl?: string;
  isFlagged?: boolean;
  flagReason?: string;
  createdAt: string;
}

export interface Lecture {
  _id: string;
  title: string;
  description?: string;
  course: Course | string;
  teacher: User | string;
  standard: number;
  subject: string;
  order: number;
  videoUrl?: string; // only present when the server allows this user to watch (free / enrolled / owner / admin)
  hasAccess?: boolean;
  videoDuration: string;
  thumbnail?: string;
  isFree: boolean;
  price: number;
  hasNotes: boolean;
  isActive: boolean;
  views?: number;
  createdAt?: string;
}

export interface Question {
  _id?: string;
  question: string;
  options: string[];
  correctAnswer?: number;
  marks: number;
  explanation?: string;
}

export interface Quiz {
  _id: string;
  title: string;
  description?: string;
  course?: Course | string;
  teacher: User;
  standard: number;
  subject: string;
  questions: Question[];
  totalMarks: number;
  timeLimit: number;
  passingMarks: number;
  isActive: boolean;
  isLiveQuiz: boolean;
  attemptLimit: number;
  createdAt: string;
}

export interface QuizAttempt {
  _id: string;
  quiz: Quiz | string;
  student: User | string;
  score: number;
  totalMarks: number;
  percentage: number;
  timeTaken: number;
  isCompleted: boolean;
  submittedAt: string;
  createdAt: string;
}

export interface Assignment {
  _id: string;
  title: string;
  description: string;
  course?: Course | string;
  teacher: User;
  standard: number;
  subject: string;
  dueDate: string;
  totalMarks: number;
  filePath?: string;
  isActive: boolean;
  submissionCount?: number;
  createdAt: string;
}

export interface AssignmentSubmission {
  _id: string;
  assignment: Assignment | string;
  student: User;
  filePath?: string;
  note?: string;
  marksObtained?: number;
  feedback?: string;
  isGraded: boolean;
  submittedAt: string;
}

export interface LiveSession {
  _id: string;
  title: string;
  description?: string;
  teacher: User;
  course?: Course | string;
  standard: number;
  subject: string;
  sessionCode: string;
  joinUrl: string;
  scheduledAt?: string;
  startedAt?: string;
  endedAt?: string;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled';
  currentParticipants: number;
  isChatEnabled: boolean;
  activeQuiz?: Quiz | string;
  totalParticipants?: number;
  createdAt: string;
}

export interface ChatMessage {
  _id?: string;
  senderName: string;
  senderRole: string;
  message: string;
  createdAt: string;
}

export interface Note {
  _id: string;
  title: string;
  lecture: Lecture | string;
  teacher: User;
  isFree: boolean;
  price: number;
  fileUrl?: string;
}

export interface Notification {
  _id: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  link?: string;
  createdAt: string;
}

export interface Enrollment {
  _id: string;
  student: User | string;
  course: Course;
  enrolledAt: string;
  completedLectures?: string[];
  completionPercentage: number;
  isCompleted: boolean;
  lastAccessedAt?: string;
}

export interface Payment {
  _id: string;
  student: User | string;
  course?: Course;
  lecture?: Lecture;
  /** title of what was bought, kept after the course / lecture / note itself was removed */
  itemTitle?: string;
  /** Olympiad exam fee payments (source === 'olympiad') */
  exam?: { _id: string; title: string; standard: number } | null;
  source?: 'course' | 'olympiad' | 'subscription';
  /** rupees */
  amount: number;
  currency: string;
  status: string;
  type: string;
  /** set when a record was marked unconfirmed (kept for audit, never revenue) */
  reviewNote?: string;
  statusBeforeReview?: string;
  /** set when the record was moved out of the active list into "Payment History" (kept for audit, never deleted) */
  archivedAt?: string;
  archiveReason?: string;
  /** why the system closed a pending payment as failed (e.g. NOT_PAID) */
  failureReason?: string;
  /** set when an admin used "Remove from History" (soft removal: the record is kept and can be restored) */
  removedAt?: string;
  removalReason?: string | null;
  provider?: string;
  /** masked Razorpay ids (order_••••1234) - enough to find the payment in the Razorpay dashboard */
  orderId?: string | null;
  paymentId?: string | null;
  paidAt?: string | null;
  createdAt: string;
}

/** Totals computed server-side by services/paymentStats.js (rupees; verified payments only count as revenue). */
export interface PaymentStats {
  totalRevenue: number;
  completedCount: number;
  pendingCount: number;
  failedCount: number;
  refundedCount: number;
  /** kept for audit, not matched to a captured LIVE payment — never counted as revenue */
  unconfirmedCount?: number;
  /** records hidden from the ACTIVE list (not confirmed / archived) — shown in "Payment History" */
  historyCount?: number;
  /** records an admin removed from the history (Removed view) */
  removedCount?: number;
  totalCount: number;
  currency: string;
}

export interface RevenueTrendPoint {
  key: string;
  month: string;
  year: number;
  revenue: number;
}

export interface Badge {
  _id: string;
  name: string;
  description: string;
  emoji: string;
  points: number;
}

export interface Participant {
  userId: string;
  name: string;
  role: string;
  isTeacher: boolean;
  isCameraOn: boolean;
  isMicOn: boolean;
  socketId: string;
}

export interface LeaderboardEntry {
  studentId: string;
  studentName: string;
  score: number;
  totalMarks: number;
  percentage: number;
  submittedAt: string;
}

// ---- Live MCQ Feature ----

export interface LiveMcq {
  mcqId: string;
  question: string;
  options: string[];
  startTimestamp: number; // ms epoch from server
  durationMs: number;     // always 15000
}

export interface McqResultEntry {
  studentId: string;
  studentName: string;
  selectedOption: number | null;
  isCorrect: boolean;
  responseTimeSec: number | null;
  rank: number;
}

export interface ScoreboardEntry {
  userId: string;
  name: string;
  correct: number;
  wrong: number;
  totalResponseTimeSec: number;
  rank: number;
}

export interface PodiumEntry {
  userId: string;
  name: string;
  correct: number;
  wrong: number;
  totalResponseTimeSec: number;
  rank: number;
  place: number;
}

// ---- Exam Feature ----

export interface ExamQuestion {
  _id?: string;
  type: 'mcq' | 'truefalse' | 'fillblank';
  question: string;
  options: string[];
  correctAnswer?: number;
  marks: number;
  explanation?: string;
  order?: number;
}

export interface Exam {
  _id: string;
  title: string;
  description?: string;
  instructions?: string;
  teacher: User | { _id: string; name: string; avatar?: string };
  standard: number;
  subject: string;
  chapter?: string;
  questions: ExamQuestion[];
  totalMarks: number;
  durationMinutes: number;
  negativeMarking: boolean;
  negativeMarkValue: number;
  passingMarks: number;
  attemptLimit: number;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  isPublished: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
  /** Online proctoring rules (see src/proctoring/types.ts); students only see { enabled: false } when it is off */
  proctoring?: Partial<import('../proctoring/types').ProctoringPolicy> & { enabled: boolean };
  // Computed fields from listing
  questionCount?: number;
  attemptCount?: number;
  myBestAttempt?: ExamAttempt | null;
  myAttemptCount?: number;
  attemptsLeft?: number | null;
  canAttempt?: boolean;
  availability?: 'available' | 'upcoming' | 'expired';
}

export interface ExamAnswer {
  questionId: string;
  selectedOption: number | null;
  answeredAt?: string;
}

export interface IntegrityEvent {
  type: 'tab-switch' | 'fullscreen-exit' | 'copy-paste';
  timestamp: string;
}

export interface ExamAttempt {
  _id: string;
  exam: Exam | string;
  student: User | string;
  status: 'in-progress' | 'submitted' | 'auto-submitted';
  answers: ExamAnswer[];
  draftAnswers?: Record<string, number | null>;
  startedAt: string;
  submittedAt?: string;
  timeTaken: number;
  score: number;
  totalMarks: number;
  percentage: number;
  integrityEvents?: IntegrityEvent[];
  attemptNumber: number;
  rank?: number;
  deadline?: string;
  remainingSeconds?: number;
  submissionReason?: 'MANUAL' | 'TIMER' | 'PROCTORING' | 'SYSTEM';
  /** teacher results: proctoring flags / counts for this attempt (null when the exam was not proctored) */
  proctoring?: import('../proctoring/types').ProctoringSummary | null;
}

export interface ExamResult {
  score: number;
  totalMarks: number;
  percentage: number;
  timeTaken: number;
  rank: number;
  totalAttemptees: number;
  percentile: number;
  passed: boolean;
  status?: 'submitted' | 'auto-submitted';
  submissionReason?: string | null;
}

export interface ExamQuestionReview {
  questionId: string;
  question: string;
  type: string;
  options: string[];
  correctAnswer: number;
  selectedOption: number | null;
  isCorrect: boolean;
  marks: number;
  explanation?: string;
}

export interface SupportMessage {
  _id?: string;
  sender: string;
  senderName: string;
  senderRole: 'student' | 'teacher' | 'admin';
  message: string;
  attachmentUrl?: string | null;
  createdAt: string;
}

export interface SupportTicket {
  _id: string;
  user: string;
  userName: string;
  userRole: 'student' | 'teacher';
  subject: string;
  category: 'bug' | 'glitch' | 'live-class' | 'payment' | 'course-content' | 'account' | 'other';
  status: 'open' | 'in-progress' | 'resolved';
  messages: SupportMessage[];
  lastMessageAt: string;
  firstRespondedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DoubtMessage {
  _id?: string;
  sender: string;
  senderName: string;
  senderRole: 'student' | 'teacher';
  message: string;
  attachmentUrl?: string | null;
  createdAt: string;
}

export interface CourseDoubtThread {
  _id: string;
  course: string | { _id: string; title: string; subject: string; standard: number };
  student: string;
  studentName: string;
  teacher: string;
  teacherName: string;
  messages: DoubtMessage[];
  lastMessageAt: string;
  lastSenderRole: 'student' | 'teacher';
  createdAt: string;
  updatedAt: string;
}
