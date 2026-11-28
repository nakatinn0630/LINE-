/**
 * Apps Script に公開する関数の一覧。
 * ビルド時に、ここで export した関数がグローバル関数として Code.js に書き出される。
 */

export {
  doGet,
  doPost,
  menuAnnounce,
  menuCheck,
  menuConnectionTest,
  menuIssueAdminCode,
  menuPrepareForms,
  menuRemind,
  menuRotateWebhookKey,
  menuRunScheduler,
  menuSetToken,
  menuSetWebhook,
  onEdit,
  onOpen,
  runScheduler,
  setup,
} from './main';
