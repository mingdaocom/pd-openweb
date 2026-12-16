import React, { Component } from 'react';
import cx from 'classnames';
import _, { find, get } from 'lodash';
import PropTypes from 'prop-types';
import styled from 'styled-components';
import { EditingBar } from 'ming-ui';
import { Button, Modal, WaterMark } from 'ming-ui/antd-components';
import { withOpeners } from 'ming-ui/hooks/useFunctionWrapComponent';
import externalPortalAjax from 'src/api/externalPortal';
import paymentAjax from 'src/api/payment.js';
import worksheetAjax from 'src/api/worksheet';
import DragCore from 'worksheet/common/DragCore';
import DragMask from 'worksheet/common/DragMask';
import { checkRuleLocked } from 'src/components/Form/core/formUtils';
import { openPreviewAttachments as openPreviewAttachmentsWith } from 'src/components/previewAttachments/previewAttachments';
import SheetWorkflow from 'src/pages/workflow/components/SheetWorkflow';
import { getTitleTextFromControls } from 'src/utils/domain/control/display';
import { permitList } from 'src/utils/domain/control/formEnum';
import { updateOptionsOfControls } from 'src/utils/domain/control/options';
import { isRelateRecordTableControl } from 'src/utils/domain/control/type';
import { isOpenPermit } from 'src/utils/domain/permission/worksheet';
import { VersionProductType } from 'src/utils/domain/shared/productFeatures';
import { RECORD_INFO_FROM, RELATE_RECORD_SHOW_TYPE } from 'src/utils/domain/worksheet/constants';
import { getRecordTempValue } from 'src/utils/domain/worksheet/record';
import { emitter } from 'src/utils/platform/browser/dom';
import { isPublicLink } from 'src/utils/platform/runtime/shareState';
import { getTranslateInfo } from 'src/utils/services/app';
import { KVGet, removeTempRecordValueFromLocal, saveTempRecordValueToLocal } from 'src/utils/services/cache/record';
import { addBehaviorLog, getFeatureStatus } from 'src/utils/services/project';
import { alertIfNotUnauthorized } from 'src/utils/services/request/error';
import { getRowGetType } from 'src/utils/services/worksheet/access';
import SheetContext from '../Sheet/SheetContext';
import { deleteRecord, handleSubmitDraft, loadRecord, RecordApi, updateRecord, updateRecordLockStatus } from './crtl';
import RecordEditLock from './RecordEditLock';
import RecordForm from './RecordForm';
import Header from './RecordForm/Header';
import RecordInfoContext from './RecordInfoContext';
import RecordInfoRight from './RecordInfoRight';
import './RecordInfo.less';

// 右侧面板统一最小宽度
const SIDE_MIN_WIDTH = 320;

const Drag = styled(DragCore)`
  z-index: 11;
  width: 10px;
  height: 100%;
  margin-right: -10px;
  cursor: ew-resize;
  &:hover {
    border-left: 2px solid var(--color-border-primary);
  }
`;

const LoadMask = styled.div`
  position: absolute;
  width: 100%;
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  background: var(--color-background-overlay-white);
  z-index: 2;
`;

// 空格在这些元素上有原生语义（输入空格、激活按钮、展开下拉），不能拦截
const INTERACTIVE_TARGET_SELECTOR =
  'input, textarea, select, button, a, [contenteditable="true"], [role="button"], [role="textbox"], [role="combobox"]';

function isInteractiveTarget(target) {
  if (!target || !target.tagName) return false;
  if (target.isContentEditable) return true;

  return !!(target.closest && target.closest(INTERACTIVE_TARGET_SELECTOR));
}

function getSideVisible(from) {
  if (from === RECORD_INFO_FROM.DRAFT) {
    return false;
  } else if (from === RECORD_INFO_FROM.WORKFLOW) {
    const data = localStorage.getItem('recordInfoOfWorkflowSideVisible');
    return _.isNull(data) ? true : Boolean(data);
  } else {
    const data = localStorage.getItem('recordInfoSideVisible');
    return _.isNull(data) ? true : Boolean(data);
  }
}

function getRecordInfoRightConfig({
  payConfig = {},
  isSubList,
  sheetSwitchPermit,
  viewId,
  workflow,
  approved,
  allowExAccountDiscuss,
  isPortal,
  isPublicChatbot,
}) {
  const hiddenTabs = [];
  const noApproved =
    !isOpenPermit(permitList.approveDetailsSwitch, sheetSwitchPermit, viewId) || (isPortal && !approved);

  if (!payConfig.rowDetailIsShowOrder) {
    hiddenTabs.push('pay');
  }

  if (isSubList || !isOpenPermit(permitList.recordDiscussSwitch, sheetSwitchPermit, viewId)) {
    hiddenTabs.push('discuss', 'files');
  }

  if (!isOpenPermit(permitList.recordLogSwitch, sheetSwitchPermit, viewId)) {
    hiddenTabs.push('logs');
  }

  if (noApproved || workflow) {
    hiddenTabs.push('approval');
  }

  if (!workflow) {
    hiddenTabs.push('workflow');
  }

  if (isPortal || isPublicChatbot) {
    hiddenTabs.push('files');
    if (!allowExAccountDiscuss) {
      hiddenTabs.push('discuss');
    }
  }

  const uniqueHiddenTabs = [...new Set(hiddenTabs)];

  return {
    hiddenTabs: uniqueHiddenTabs,
    visible: uniqueHiddenTabs.length < 6,
  };
}

class RecordInfo extends Component {
  static propTypes = {
    width: PropTypes.number,
    visible: PropTypes.bool,
    isCharge: PropTypes.bool,
    allowAdd: PropTypes.bool,
    defaultSideVisible: PropTypes.bool,
    onSideVisibleChange: PropTypes.func,
    disableSideVisibleCache: PropTypes.bool,
    isOpenNewAddedRecord: PropTypes.bool,
    notDialog: PropTypes.bool,
    showPrevNext: PropTypes.bool,
    instanceId: PropTypes.string, // 仅工作流调用需要 流程实例id
    workId: PropTypes.string, // 仅工作流调用需要 运行节点id
    appId: PropTypes.string,
    appSectionId: PropTypes.string,
    viewId: PropTypes.string,
    recordId: PropTypes.string,
    worksheetId: PropTypes.string,
    from: PropTypes.number,
    view: PropTypes.shape({}),
    sheetSwitchPermit: PropTypes.arrayOf(PropTypes.shape({})),
    isSubList: PropTypes.bool,
    allowEdit: PropTypes.bool,
    updateSuccess: PropTypes.func,
    updateWorksheetControls: PropTypes.func,
    projectId: PropTypes.string,
    currentIndex: PropTypes.number,
    hideRecordInfo: PropTypes.func,
    updateRows: PropTypes.func,
    hideRows: PropTypes.func,
    currentSheetRows: PropTypes.arrayOf(PropTypes.shape({})),
    renderHeader: PropTypes.func, // 渲染头部组件的方法
    renderAbnormal: PropTypes.func, // 渲染异常
    workflow: PropTypes.element,
    hideEditingBar: PropTypes.bool, // 隐藏编辑提示层
    handleSwitchRecord: PropTypes.func, //切换记录回调
    customBtnTriggerCb: PropTypes.func, //自定义按钮回调
    worksheetInfo: PropTypes.shape({}), // 工作表信息（草稿记录弹层使用）
    updateDraftList: PropTypes.func, // 更新草稿列表
    addNewRecord: PropTypes.func, // 草稿提交后更新记录列表
    isRelateRecord: PropTypes.bool, // 是否是关联表记录
    modal: PropTypes.shape({ confirm: PropTypes.func }),
  };
  static defaultProps = {
    showPrevNext: false,
    editable: true,
    view: {},
    sheetSwitchPermit: [],
    hideRecordInfo: () => {},
    updateRows: () => {},
    hideRows: () => {},
    from: RECORD_INFO_FROM.WORKSHEET,
    currentSheetRows: [],
    hideEditingBar: false,
  };
  static contextType = SheetContext;
  constructor(props) {
    super(props);
    const sideVisible = _.isBoolean(props.defaultSideVisible) ? props.defaultSideVisible : getSideVisible(props.from);

    this.state = {
      loading: true,
      submitLoading: false,
      isSettingTempData: false,
      formSectionWidth: 0,
      sideWidth: this.getSideWidth(),
      recordinfo: {},
      tempFormData: [],
      updateControlIds: [],
      sheetSwitchPermit: props.sheetSwitchPermit,
      appId: props.appId,
      worksheetId: props.worksheetId,
      viewId: props.viewId,
      recordId: props.recordId,
      abnormal: false, // 异常
      sideVisible,
      currentIndex: _.findIndex(props.currentSheetRows, item => {
        return _.get(item, 'rowid') === props.recordId;
      }),
      allowExAccountDiscuss: false, //允许外部用户讨论
      exAccountDiscussEnum: 0, //外部用户的讨论类型 0：所有讨论 1：不可见内部讨论
      approved: false, //允许外部用户允许查看审批流转详情
      forceShowFullValue: null,
      widgetStyle: props.widgetStyle,
      relateRecordData: {},
      restoreVisible: false,
      payConfig: {}, //支付相关
      discussCount: undefined,
      editLockedUser: null,
      isRecordLock: false, // 记录锁定
    };
    this.currentPropsRecordId = props.recordId;
    this.hadWaterMark = window.hadWaterMark;
    this.debounceRefresh = _.debounce(this.refreshEvent, 1000);
    this.refreshEvents = {};
    this.cellObjs = {};
    this.draftType = 'save'; // save: 保存  submit: 提交,
  }

  componentDidMount() {
    emitter.addListener('RELOAD_RECORD_INFO', this.debounceRefresh);
    window.addEventListener('keydown', this.handleRecordInfoKeyDown);
    this.loadRecord({ recordId: this.state.recordId });
    this.getPayConfig(this.state.recordId);
  }

  componentDidUpdate(prevProps) {
    if (prevProps !== this.props) {
      if ((this.props.recordId !== prevProps.recordId || this.props.flag !== prevProps.flag) && this.props.recordId) {
        this.setState({
          loading: true,
          recordId: this.props.recordId,
          discussCount: this.props.recordId !== prevProps.recordId ? 0 : this.state.discussCount,
          abnormal: false,
          currentIndex: _.findIndex(prevProps.currentSheetRows, item => {
            return _.get(item, 'rowid') === this.props.recordId;
          }),
        });
        this.loadRecord({
          needReLoadSheetSwitch: this.props.worksheetId !== this.state.worksheetId,
          recordId: this.props.recordId,
          props: this.props,
        });
        this.getPayConfig(this.props.recordId);
      }

      const changes = {};

      if (this.props.worksheetId !== this.state.worksheetId) {
        changes.worksheetId = this.props.worksheetId;
      }

      if (this.props.viewId !== this.state.viewId) {
        changes.viewId = this.props.viewId;
      }

      if (this.props.viewId !== prevProps.viewId && _.isBoolean(this.props.defaultSideVisible)) {
        changes.sideVisible = this.props.defaultSideVisible;
        changes.hideRight = undefined;
      }

      if (this.props.appId !== this.state.appId) {
        changes.appId = this.props.appId;
      }

      if (!_.isEmpty(changes)) {
        this.setState(changes);
      }

      this.currentPropsRecordId = this.props.recordId;
    }
  }

  componentWillUnmount() {
    window.removeEventListener('keydown', this.handleRecordInfoKeyDown);
    emitter.removeListener('RELOAD_RECORD_INFO', this.debounceRefresh);

    this.recordEditLock?.destroy();
  }

  get isPublicShare() {
    return (
      _.get(window, 'shareState.isPublicRecord') ||
      _.get(window, 'shareState.isPublicView') ||
      _.get(window, 'shareState.isPublicPage') ||
      _.get(window, 'shareState.isPublicQuery') ||
      _.get(window, 'shareState.isPublicPrint')
    );
  }

  get discussId() {
    const url = new URL(location.href);
    const discussId = url.searchParams.get('inboxId');

    if (this.props.notDialog && discussId) {
      return discussId;
    }

    return undefined;
  }

  loadTempValue({ updateTime } = {}) {
    const { recordId } = this.props;
    const { viewId, iseditting, tempFormData, isRecordLock } = this.state;
    if (!viewId || isRecordLock) return;
    let tempData;

    const handleFillValue = () => {
      if (tempData && !iseditting) {
        this.setState({ isSettingTempData: true });
        const savedData = safeParse(tempData);

        if (_.isEmpty(savedData)) {
          this.setState({ isSettingTempData: false });
          return;
        }

        const { create_at, value } = savedData;
        const tempRecordCreateTime = new Date(create_at);
        const recordUpdateTime = new Date(updateTime);

        if (tempRecordCreateTime > recordUpdateTime) {
          const newTempData = tempFormData.map(c =>
            typeof value[c.controlId] !== 'undefined' && !((c.type === 29 && c.enumDefault !== 1) || c.type === 34)
              ? {
                  ...c,
                  value:
                    c.type === 34
                      ? {
                          // action: 'clearAndSet',con
                          rows: value[c.controlId],
                        }
                      : value[c.controlId],
                }
              : c,
          );

          if (
            _.isEmpty(
              newTempData.filter(
                c =>
                  typeof value[c.controlId] !== 'undefined' &&
                  !((c.type === 29 && c.enumDefault !== 1) || c.type === 34),
              ),
            )
          ) {
            this.setState({ isSettingTempData: false });
            return;
          }

          this.setState(
            {
              restoreVisible: tempRecordCreateTime,
              tempFormData: newTempData,
              formFlag: Math.random().toString(),
              isSettingTempData: false,
            },
            () => {
              setTimeout(() => {
                if (this.recordform.current && this.recordform.current.dataFormat) {
                  this.recordform.current.dataFormat.controlIds = tempFormData
                    .filter(c => value[c.controlId] && !((c.type === 29 && c.enumDefault !== 1) || c.type === 34))
                    .map(c => c.controlId);
                }
              }, 300);
            },
          );
        } else {
          this.setState({ isSettingTempData: false });
        }
      }
    };

    if (window.isWxWork) {
      KVGet(`${md.global.Account.accountId}${viewId}-${recordId}-recordInfo`).then(data => {
        tempData = data;
        handleFillValue();
      });
    } else {
      tempData = localStorage.getItem(`recordInfo_${viewId}-${recordId}`);
      handleFillValue();
    }
  }
  getPortalConfigSet = async nextProps => {
    const { appId } = nextProps;

    if (!appId) {
      return {};
    }

    return externalPortalAjax.getConfig({ appId });
  };

  getPayConfig = (recordId, updateFlag) => {
    const { worksheetId, viewId, enablePayment, from } = this.props;
    const isPayShare = location.search.includes('payshare=true');
    // 支付配置（开启支付或分享支付） && 不是草稿箱
    if (!((enablePayment || isPayShare) && from !== RECORD_INFO_FROM.DRAFT)) return;
    const rowId = recordId || this.state.recordId;

    paymentAjax
      .checkPayOrderForRowDetail({
        worksheetId,
        rowId,
        viewId,
        isOtherPayment: location.search.includes('payshare=true'),
      })
      .then(res => {
        this.setState({ payConfig: res, formFlag: updateFlag ? Math.random().toString() : this.state.formFlag });
      });
  };

  getSideWidth() {
    const sideWidth = parseInt(localStorage.getItem('RECORD_INFO_SIDE_WIDTH') || 400, 10);

    if (_.isNaN(sideWidth)) {
      return 400;
    }

    return sideWidth;
  }

  getAllowEdit = recordinfo => {
    const { from, allowAdd, allowEdit } = this.props;

    return from === RECORD_INFO_FROM.DRAFT ? allowAdd : _.isUndefined(allowEdit) ? recordinfo.allowEdit : allowEdit;
  };

  getIsEditLockOpen = recordinfo => {
    const { projectId, from } = this.props;
    const featureType = getFeatureStatus(projectId, VersionProductType.editProtect);
    const rowEditLock = safeParse(_.get(recordinfo, 'advancedSetting.roweditlock')) || {};

    return (
      featureType === '1' &&
      from !== RECORD_INFO_FROM.DRAFT &&
      !_.get(window, 'shareState.isPublicForm') &&
      this.getAllowEdit(recordinfo) &&
      rowEditLock.isopen === '1'
    );
  };

  async loadRecord({
    recordId,
    props,
    needReLoadSheetSwitch,
    closeWhenNotViewData,
    needUpdateControlIds,
    cb = _.noop,
  }) {
    const {
      from,
      view = {},
      controls,
      allowAdd,
      appId,
      viewId,
      worksheetId,
      relationWorksheetId,
      instanceId,
      workId,
      rules,
      isWorksheetQuery,
      isWorksheetRowLand,
      hideRows,
      hideRecordInfo,
      disableOpenRecordFromRelateRecord,
      isRelateRecord,
      onError = _.noop,
      notDialog,
      disableAutoClose,
    } = props || this.props;
    // 记录落地页本身就是整页 URL，关掉只剩空白，一直是渲染异常态而非关闭；
    // disableAutoClose 让没有列表上下文的入口（如聊天正文里的记录链接）沿用同样的处理
    const keepOpenWhenUnavailable = from === RECORD_INFO_FROM.WORKSHEET_ROW_LAND || disableAutoClose;
    let { sheetSwitchPermit } = this.state;
    const { isPublicShare } = this;
    const { tempFormData } = this.state;
    const isManageView = viewId === worksheetId;

    try {
      if (needReLoadSheetSwitch && !isManageView) {
        sheetSwitchPermit = await worksheetAjax.getSwitchPermit({ worksheetId });
      }

      const data = await loadRecord({
        appId,
        viewId,
        worksheetId,
        instanceId,
        workId,
        recordId,
        getType: !isRelateRecord && getRowGetType(from, { discussId: !!this.discussId }),
        getRules: !rules,
        controls,
        relationWorksheetId,
        discussId: this.discussId,
      });
      !isRelateRecord &&
        getRowGetType(from, { discussId: !!this.discussId }) !== 21 &&
        notDialog &&
        addBehaviorLog('worksheetRecord', worksheetId, { rowId: recordId }, true);

      let portalConfigSet = {};
      const { id: windowAppId, portalConfig = {} } = window?.appInfo || {};
      const isSameApp = data?.appId === windowAppId;
      const isPublic =
        isPublicShare || _.get(window, 'shareState.isPublicForm') || _.get(window, 'shareState.isPublicWorkflowRecord');

      if (isSameApp) {
        portalConfigSet = portalConfig;
      } else if (!isPublic) {
        const showDiscuss = isOpenPermit(permitList.recordDiscussSwitch, sheetSwitchPermit, viewId);
        const showApprove = isOpenPermit(permitList.approveDetailsSwitch, sheetSwitchPermit, viewId);

        if (showDiscuss || showApprove) {
          // 非同一个应用且讨论或审批没有关闭 去获取外部门户讨论设置
          try {
            portalConfigSet = await this.getPortalConfigSet(data);
          } catch (e) {
            console.log(e);
          }
        }
      }

      portalConfigSet.allowExAccountDiscuss = portalConfigSet.allowExAccountDiscuss && portalConfigSet.isEnable;
      // 关联记录可能属于其他应用，工作表名翻译需以记录实际所在应用 data.appId 为准
      data.worksheetName = getTranslateInfo(data.appId || appId, null, worksheetId).name || data.worksheetName;
      // 设置隐藏字段的 hidden 属性
      data.formData = data.formData.map(c => {
        const newControl = {
          ...c,
          hidden: c.hidden || (view.controls || _.get(data, 'view.controls') || []).includes(c.controlId),
        };

        if (disableOpenRecordFromRelateRecord) {
          try {
            newControl.advancedSetting.allowlink = '0';
          } catch (err) {
            console.error(err);
          }
        }

        if (c.type === 29 && get(c, 'advancedSetting.showtype') === String(RELATE_RECORD_SHOW_TYPE.TABLE)) {
          // 关联表格配置了过滤结果后，需要不显示实际关联数量，显示过滤后数量
          const strDefault = c.strDefault || '';
          const [isHiddenOtherViewRecord] = strDefault.split('');
          const resultfilters = safeParse(get(c, 'advancedSetting.resultfilters'));
          const filterResult = (resultfilters && resultfilters.length > 0) || !!+isHiddenOtherViewRecord;
          return filterResult
            ? {
                ...newControl,
                initialValue: c.value,
              }
            : newControl;
        } else {
          return newControl;
        }
      });
      if ((isWorksheetRowLand && viewId && !data.isViewData) || isPublicShare) {
        data.allowEdit = false;
      }

      if (_.isBoolean(closeWhenNotViewData) && closeWhenNotViewData && viewId && !data.isViewData) {
        hideRows([recordId]);
        if (!keepOpenWhenUnavailable) {
          hideRecordInfo(recordId);
          return;
        }
      }

      if (this.getIsEditLockOpen(data)) {
        if (this.recordEditLock) {
          this.recordEditLock.destroy();
          this.recordEditLock.checkAndLock.cancel();
        }

        this.recordEditLock = new RecordEditLock({
          worksheetId,
          recordId,
          openFunctionWrap: this.props.openFunctionWrap,
          rowEditLock: safeParse(_.get(data, 'advancedSetting.roweditlock')) || {},
          updateLockedUser: userInfo => this.setState({ editLockedUser: userInfo }),
          onLockCallBack: () => this.handleCancelChange(),
          onRefreshRecord: () => this.handleCancelChange(() => this.handleRefresh({ reloadDiscuss: false })),
        });
      }

      this.setState(
        {
          editLockedUser: this.recordEditLock?.lockData.lockAccount,
          ...portalConfigSet,
          sideVisible:
            data.resultCode !== 71 &&
            ((md.global.Account.isPortal &&
              !portalConfigSet.allowExAccountDiscuss &&
              (!portalConfigSet.approved ||
                !isOpenPermit(permitList.approveDetailsSwitch, sheetSwitchPermit, viewId))) ||
            isPublicShare ||
            _.get(window, 'shareState.isPublicForm') ||
            _.get(window, 'shareState.isPublicWorkflowRecord')
              ? false
              : this.state.sideVisible), //外部门户是否开启讨论
          formSectionWidth: 0,
          recordinfo: {
            ...data,
            allowAdd,
            ...(data.rules ? {} : { rules }),
            isWorksheetQuery: isWorksheetQuery || _.isUndefined(isWorksheetQuery),
          },
          tempFormData: needUpdateControlIds
            ? tempFormData
                .filter(c => !_.find(needUpdateControlIds, id => c.controlId === id))
                .concat(
                  needUpdateControlIds.map(id => _.find(data.formData, c => c.controlId === id)).filter(_.identity),
                )
            : data.formData,
          formFlag: Math.random().toString(),

          loading: false,
          refreshBtnNeedLoading: false,
          widgetStyle: data.advancedSetting || this.state.widgetStyle,
          ...(needReLoadSheetSwitch ? { sheetSwitchPermit } : {}),
          formDidMountFlag: Math.random().toString(),
          isRecordLock: data.isLock,
        },
        (...args) => {
          cb(...args);
          this.loadTempValue({ updateTime: data.updateTime });
        },
      );
    } catch (res) {
      if (instanceId && workId && res.errorCode === 10) {
        onError(res);
      }

      if (res.resultCode === 4) {
        this.setState({
          abnormal: true,
          loading: false,
          // GetRowDetail 使用 4 表示当前入口无法取得记录详情，复用现有无权限态，
          // 保留详情容器，避免 Modal 在请求结束后无提示消失
          recordinfo: { ...res, resultCode: 7 },
          refreshBtnNeedLoading: false,
        });
        return;
      }

      this.setState({
        abnormal: true,
        loading: false,
        recordinfo: res || {},
        refreshBtnNeedLoading: false,
      });
    }
  }

  handleCancel = () => {
    if (this.state.iseditting) {
      this.setState({ showCloseDialog: true });
    } else {
      this.props.hideRecordInfo();
    }
  };

  handleDelete = async e => {
    if (e && _.isFunction(e.stopPropagation)) {
      e.stopPropagation();
    }

    const { hideRecordInfo, deleteRows, onDeleteSuccess = () => {} } = this.props;
    const { recordId, worksheetId } = this.state;

    if (_.isFunction(deleteRows)) {
      deleteRows(worksheetId, [{ rowid: recordId, allowDelete: true }]);
      hideRecordInfo();
      return;
    }

    try {
      await deleteRecord({ worksheetId, recordId });
      hideRecordInfo();
      onDeleteSuccess();
      if (window.customWidgetViewIsActive) {
        emitter.emit('POST_MESSAGE_TO_CUSTOM_WIDGET', {
          action: 'delete-record',
          value: recordId,
        });
      }

      alert(_l('删除成功'));
    } catch (err) {
      console.log(err);
      alertIfNotUnauthorized(err, _l('删除失败'), 2);
    }
  };

  switchRecord = isNext => {
    const { recordId, iseditting, tempFormData, restoreVisible } = this.state;
    const { handleSwitchRecord } = this.props;

    if (iseditting || restoreVisible) {
      alert(_l('请先保存或取消当前更改'), 3);
      return;
    }

    $('.mdEditorSave').click();
    const { currentSheetRows } = this.props;
    const index = _.findIndex(currentSheetRows, record => {
      return record && record.rowid === recordId;
    });
    const newIndex = isNext ? index + 1 : index - 1;

    if (!currentSheetRows[newIndex]) {
      return;
    }

    if (typeof handleSwitchRecord === 'function') {
      handleSwitchRecord(currentSheetRows[newIndex]);
      return;
    }

    const newRecordId = currentSheetRows[newIndex].rowid;
    const appId = _.get(currentSheetRows, `${newIndex}.appId`);
    const viewId = _.get(currentSheetRows, `${newIndex}.viewId`);
    const worksheetId = _.get(currentSheetRows, `${newIndex}.worksheetId`);
    this.setState({
      tempFormData: tempFormData.map(c => (isRelateRecordTableControl(c) ? { ...c, value: undefined } : c)),
    });
    addBehaviorLog('worksheetRecord', worksheetId || this.state.worksheetId, { rowId: newRecordId }); // 埋点
    this.loadRecord({
      needReLoadSheetSwitch: worksheetId !== this.state.worksheetId,
      recordId: newRecordId,
      props: worksheetId
        ? {
            ...this.props,
            appId,
            viewId,
            worksheetId,
          }
        : undefined,
    });
    this.getPayConfig(newRecordId);
    this.setState({
      recordId: newRecordId,
      currentIndex: newIndex,
      discussCount: 0,
      ...(worksheetId ? { appId, viewId, worksheetId } : {}),
    });
  };

  updateRecordLock = () => {
    const { updateRows } = this.props;
    const { recordinfo, recordId } = this.state;

    if (recordinfo.roleType === 2 && !isPublicLink()) {
      updateRecordLockStatus(
        {
          ..._.pick(this.props, ['appId', 'viewId', 'worksheetId']),
          recordId,
          updateType: this.state.isRecordLock ? 42 : 41,
        },
        (err, resdata) => {
          if (resdata) {
            const changedValue = { sys_lock: resdata.sys_lock };
            updateRows([recordId], _.omit(resdata, ['allowedit', 'allowdelete']), changedValue);
            this.setState({
              recordinfo: { ...recordinfo, ...changedValue },
              isRecordLock: resdata.sys_lock,
            });
            this.handleCancelChange();
            if (resdata.sys_lock) {
              alert(_l('%0锁定成功', recordinfo.entityName));
            } else {
              alert(_l('%0已解锁', recordinfo.entityName));
            }
          }
        },
      );
    }
  };

  handleRecordInfoKeyDown = e => {
    const { tableType, showPrevNext } = this.props;
    // 嵌入视图不支持上下页快捷操作
    if (get(this.context, 'config.fromEmbed')) return;

    if (e.key === ' ' && !isInteractiveTarget(e.target) && !(this.con && this.con.querySelector('.cell.focus'))) {
      // 弹层内点击后焦点会落到 antd Modal 的面板（带 tabIndex=-1），此时空格会触发浏览器默认翻页，
      // 把弹层或整页滚走（如公开查询页 body 可滚动），先统一拦掉默认行为
      e.preventDefault();

      // 经典表格下焦点仍在 body 时，保持原有的「空格关闭记录详情」快捷操作
      if (tableType === 'classic' && e.target.tagName.toLowerCase() === 'body') {
        this.handleCancel();
        e.stopPropagation();
      }

      return;
    }

    const { currentSheetRows } = this.props;
    let activeDialogRecordId;

    try {
      const filterEmbedViewRecord = [...document.querySelectorAll('.recordInfoCon')].filter(i => {
        return !i.closest('.viewContainer');
      });
      activeDialogRecordId = filterEmbedViewRecord.pop().getAttribute('data-record-id');
    } catch (err) {
      console.log(err);
    }

    if (activeDialogRecordId !== this.state.recordId) {
      return;
    }

    const canPrev = currentSheetRows.length > 0 && this.state.currentIndex !== 0;
    const canNext = currentSheetRows.length > 0 && this.state.currentIndex !== currentSheetRows.length - 1;

    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.keyCode === 188) {
      if (showPrevNext) {
        if (canPrev) {
          this.switchRecord(false);
        } else {
          alert(_l('没有更多了'), 3);
        }
      }

      e.preventDefault();
      e.stopPropagation();
    } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.keyCode === 190) {
      if (showPrevNext) {
        if (canNext) {
          this.switchRecord(true);
        } else {
          alert(_l('没有更多了'), 3);
        }
      }

      e.preventDefault();
      e.stopPropagation();
    }
  };

  renderDialogs() {
    const { hideRecordInfo } = this.props;
    const { viewId, showCloseDialog } = this.state;

    return (
      <React.Fragment>
        {showCloseDialog && (
          <Modal
            open={showCloseDialog}
            mask={{ closable: true }}
            keyboard
            title={
              <React.Fragment>
                <div className="Red">{_l('您有未保存的修改，确定要离开此页吗？')}</div>
                <div className="Font13 Normal textSecondary mTop8">{_l('如果不保存，修改的内容将会丢失')}</div>
              </React.Fragment>
            }
            onCancel={() => {
              this.setState({ showCloseDialog: false });
            }}
            onOk={() => {
              this.recordEditLock?.cancelEditLock();
              removeTempRecordValueFromLocal('recordInfo', viewId + '-' + this.state.recordId);
              hideRecordInfo();
            }}
          />
        )}
      </React.Fragment>
    );
  }

  handleFormChange = (data, ids = []) => {
    const { from } = this.props;
    const { viewId, recordinfo, updateControlIds } = this.state;

    if (this.recordEditLock && !this.recordEditLock.checkAndLock()) {
      return;
    }

    let doNotTriggerEditing = false;

    if (!this.state.iseditting && ids.length === 1 && get(find(data, { controlId: ids[0] }), 'type') === 37) {
      doNotTriggerEditing = true;
    }

    const tempRecordValue = getRecordTempValue(data, undefined, { updateControlIds: ids });

    if (viewId && !doNotTriggerEditing) {
      this.tempSaving = saveTempRecordValueToLocal(
        'recordInfo',
        viewId + '-' + this.state.recordId,
        JSON.stringify({ create_at: Date.now(), value: tempRecordValue }),
      );
    }

    const isDraftChildTableDefault =
      from === RECORD_INFO_FROM.DRAFT && data.filter(t => t.type === 34).some(it => _.get(it, 'value.isDefault'));
    this.setState({
      restoreVisible: false,
      tempFormData: data.map(c => (c.type === 34 ? { ...c, value: undefined } : c)),
      iseditting: doNotTriggerEditing ? false : !isDraftChildTableDefault && this.getAllowEdit(recordinfo),
      updateControlIds: _.uniqBy(updateControlIds.concat(ids)),
    });
  };

  onSubmit = ({
    callback,
    noSave,
    ignoreError,
    ignoreAlert = false,
    ignoreDialog = false,
    silent = false,
    draftType,
  } = {}) => {
    if (window.isPublicApp) {
      alert(_l('预览模式下，不能操作'), 3);
      return;
    }

    this.draftType = draftType;
    this.submitOptions = { callback, noSave, ignoreError };
    this.setState({ submitLoading: true });
    setTimeout(
      () => {
        this.hasFocusingRelateRecordTags = false;
        if (this.recordform.current) {
          this.recordform.current.submitFormData({ ignoreAlert, silent, ignoreDialog });
        }
      },
      this.hasFocusingRelateRecordTags || window.cellTextIsBlurring ? 1000 : 0,
    );
  };

  onSave = (error, { data, updateControlIds, handleRuleError, handleServiceError, alertLockError }) => {
    const { from, updateDraftList, addNewRecord } = this.props;
    const { callback = () => {}, noSave, ignoreError } = this.submitOptions || {};
    data = data.filter(c => !isRelateRecordTableControl(c, { ignoreInFormTable: true }));
    if (error && !ignoreError) {
      callback({ error: true });
      this.setState({ submitLoading: false });
      return;
    }

    const {
      projectId,
      instanceId,
      workId,
      updateSuccess,
      updateRows,
      hideRows,
      hideRecordInfo,
      updateWorksheetControls,
      allowEmptySubmit,
      view = {},
      isRelateRecord,
    } = this.props;
    const { appId, viewId, worksheetId, recordId, recordinfo } = this.state;
    let hasError;

    if (hasError && !ignoreError) {
      alert(_l('请正确填写%0', recordinfo.entityName), 3);
      if (_.isFunction(callback)) {
        callback({ error: true });
      }

      this.setState({
        submitLoading: false,
      });
      return false;
    }

    if (noSave) {
      this.setState({
        submitLoading: false,
      });
      callback();
      return;
    }

    this.abortChildTable();

    const isDraft = from === RECORD_INFO_FROM.DRAFT && !isRelateRecord;

    if (isDraft && this.draftType === 'submit') {
      // 提交草稿（转为正常记录）
      handleSubmitDraft(
        {
          formData: data,
          worksheetId,
          viewId,
          appId,
          recordId,
          rules: _.get(this.props, 'worksheetInfo.rules'),
          triggerUniqueError: badData => {
            if (this.recordform.current && _.isFunction(this.recordform.current.uniqueErrorUpdate)) {
              this.recordform.current.uniqueErrorUpdate(badData);
            }
          },
          setSubListUniqueError: badData => {
            if (get(this, 'recordform.current.dataFormat.callStore')) {
              this.recordform.current.dataFormat.callStore('setUniqueError', { badData });
            }
          },
          setRuleError: badData => handleRuleError(badData),
          alertLockError: () => alertLockError(),
          setServiceError: badData => handleServiceError(badData),
          onSubmitEnd: () => {
            this.setState({ submitLoading: false });
            this.props.hideRecordInfo();
          },
          onSubmitSuccess: rowData => {
            // 更新草稿列表
            if (_.isFunction(updateDraftList)) {
              updateDraftList(recordId);
            }

            // 更新记录列表
            if (_.isFunction(addNewRecord)) {
              addNewRecord(rowData, view);
            }
          },
        },
        err => {
          setTimeout(() => {
            this.setState({
              submitLoading: false,
            });
          }, 600);
          if (err) {
            callback({ error: err });
          }
        },
      );
      return;
    }

    updateRecord(
      {
        appId,
        viewId,
        getType: isDraft || isRelateRecord ? undefined : getRowGetType(from, { discussId: !!this.discussId }),
        worksheetId,
        recordId,
        projectId,
        instanceId,
        workId,
        data,
        updateControlIds,
        updateSuccess,
        isDraft: from === RECORD_INFO_FROM.DRAFT && !isRelateRecord,
        allowEmptySubmit,
        triggerUniqueError: badData => {
          if (this.recordform.current && _.isFunction(this.recordform.current.uniqueErrorUpdate)) {
            this.recordform.current.uniqueErrorUpdate(badData);
          }
        },
        setSubListUniqueError: badData => {
          if (get(this, 'recordform.current.dataFormat.callStore')) {
            this.recordform.current.dataFormat.callStore('setUniqueError', { badData });
          }
        },
        setRuleError: badData => handleRuleError(badData),
        alertLockError: () => alertLockError(),
        setServiceError: badData => handleServiceError(badData),
      },
      (err, resdata, logId) => {
        setTimeout(() => {
          this.setState({
            submitLoading: false,
          });
        }, 600);
        if (!err) {
          let newFormData = recordinfo.formData.map(c => {
            let value = resdata[c.controlId];
            return _.assign({}, c, { value, count: resdata[`rq${c.controlId}`] });
          });
          updateRows([recordId], _.omit(resdata, ['allowedit', 'allowdelete']), _.pick(resdata, updateControlIds));
          // 更新草稿列表
          if (_.isFunction(updateDraftList)) {
            updateDraftList(recordId, resdata);
          }

          if (window.customWidgetViewIsActive) {
            emitter.emit('POST_MESSAGE_TO_CUSTOM_WIDGET', {
              action: 'update-record',
              value: resdata,
            });
          }

          // 必须先 reset 落撤销基线，再触发控件刷新：refreshAsyncLoadControl 会让内嵌关联表格
          // refresh()，同步 RESET 把 tableState.count 清零后才异步拉数，若此时才 reset，
          // 基线快照会存成 count:0，之后再编辑点取消会恢复出「共0行」
          if (get(this, 'recordform.current.dataFormat.callStore')) {
            this.recordform.current.dataFormat.callStore('reset');
          }

          this.refreshAsyncLoadControl();

          if (viewId && !resdata.isviewdata) {
            hideRows([recordId]);
            if (from !== RECORD_INFO_FROM.WORKSHEET_ROW_LAND) {
              hideRecordInfo();
            }
          }

          this.getPayConfig();
          if (_.isFunction(callback)) {
            callback({ logId });
          }

          this.setState({ iseditting: false });
          this.recordEditLock?.cancelEditLock();
          // 处理选项自定义选项
          const newOptionControls = updateOptionsOfControls(data, resdata);

          if (newOptionControls.length) {
            if (_.isFunction(updateWorksheetControls)) {
              updateWorksheetControls(newOptionControls);
            }

            newFormData = newFormData.map(c => {
              const optionControl = _.find(newOptionControls, noc => noc.controlId === c.controlId);
              return optionControl
                ? { ...optionControl, value: resdata[optionControl.controlId] || optionControl.value }
                : c;
            });
          }

          this.setState({
            formFlag: Math.random().toString(),
            tempFormData: newFormData,
            recordinfo: { ...recordinfo, formData: newFormData },
            updateControlIds: [],
            isRecordLock: resdata.sys_lock,
          });
          removeTempRecordValueFromLocal('recordInfo', viewId + '-' + this.state.recordId);
          if (_.isFunction(this.refreshEvents.loadcustombtns)) {
            if (_.isFunction(_.get(this, 'tempSaving.cancel'))) {
              _.get(this, 'tempSaving.cancel')();
            }

            this.refreshEvents.loadcustombtns();
          }
        } else {
          callback({ error: err });
        }
      },
    );
  };

  updateRecordOwner = (newOwner, record) => {
    const { updateRows } = this.props;
    const { recordId, recordinfo } = this.state;
    const changedValue = { ownerid: JSON.stringify([newOwner]) };
    updateRows([recordId], _.omit(record, ['allowedit', 'allowdelete']), changedValue);
    this.setState({
      recordinfo: { ...recordinfo, ownerAccount: newOwner },
    });
  };

  abortChildTable = () => {
    Object.keys(this.cellObjs).forEach(key => {
      if (_.get(this, `cellObjs.${key}.cell.updateAbortController`)) {
        this.cellObjs[key].cell.updateAbortController();
      }
    });
  };

  handleCancelChange = (cb = () => {}) => {
    const { viewId, recordinfo } = this.state;
    this.recordEditLock?.cancelEditLock();
    removeTempRecordValueFromLocal('recordInfo', viewId + '-' + this.state.recordId);
    emitter.emit('SAVE_CANCEL_RECORD');
    this.setState(
      {
        tempFormData: recordinfo.formData || [],
        iseditting: false,
        formFlag: Math.random().toString(),
      },
      () => {
        if (get(this, 'recordform.current.dataFormat.callStore')) {
          this.recordform.current.dataFormat.callStore('cancelChange');
        }

        this.abortChildTable();
        _.isFunction(cb) && cb();
      },
    );
  };

  refreshEvent = ({ worksheetId, recordId, closeWhenNotViewData }) => {
    const { iseditting } = this.state;

    if (!iseditting && worksheetId === this.state.worksheetId && recordId === this.state.recordId) {
      this.handleRefresh({ closeWhenNotViewData, reloadDiscuss: false });
    }
  };

  handleRefresh = ({ closeWhenNotViewData, doNotResetPageIndex, reloadDiscuss = true } = {}) => {
    if (this.state.iseditting) {
      return;
    }

    this.setState({ refreshBtnNeedLoading: true });
    const { recordId, worksheetId, appId, viewId } = this.state;
    addBehaviorLog('worksheetRecord', this.state.worksheetId, { rowId: recordId }); // 埋点
    this.loadRecord({
      recordId,
      closeWhenNotViewData,
      props: {
        ...this.props,
        appId,
        viewId,
        worksheetId,
      },
      isRefresh: true,
      cb: () => {
        _.each(this.refreshEvents || {}, fn => {
          if (_.isFunction(fn)) {
            fn({ doNotResetPageIndex });
          }
        });
      },
    });
    this.getPayConfig(recordId);
    if (reloadDiscuss) {
      emitter.emit('RELOAD_RECORD_INFO_DISCUSS');
    }

    emitter.emit('RELOAD_RECORD_INFO_LOG');
    emitter.emit('RELOAD_RECORD_INFO_PRINT_LIST');
  };

  refreshAsyncLoadControl = () => {
    const { tempFormData } = this.state;
    tempFormData.forEach(c => {
      if (_.isFunction(this.refreshEvents[c.controlId])) {
        this.refreshEvents[c.controlId]({ noLoading: true });
      }
    });
  };

  openPreviewAttachments = (...args) => openPreviewAttachmentsWith(this.props.openFunctionWrap, ...args);

  handleUnMask = () => {
    this.setState({ forceShowFullValue: true });
  };

  getRecordApi = () => {
    const { appId, viewId, worksheetId, recordId } = this.state;
    return new RecordApi({ appId, worksheetId, viewId, recordId });
  };

  // 提交草稿
  submitDraft = () => {
    const { worksheetInfo, modal } = this.props;

    const doubleConfirm = safeParse(_.get(worksheetInfo, 'advancedSetting.doubleconfirm'));

    if (_.get(worksheetInfo, 'advancedSetting.enableconfirm') === '1') {
      modal.confirm({
        title: <div className="breakAll">{doubleConfirm.confirmMsg}</div>,
        content: doubleConfirm.confirmContent,
        okText: (
          <div
            className="InlineBlock ellipsis"
            style={{
              maxWidth: 100,
            }}
          >
            {doubleConfirm.sureName}
          </div>
        ),

        cancelText: (
          <div
            className="InlineBlock ellipsis"
            style={{
              maxWidth: 100,
            }}
          >
            {doubleConfirm.cancelName}
          </div>
        ),

        onOk: () =>
          this.onSubmit({
            draftType: 'submit',
          }),
      });

      return;
    }

    this.onSubmit({ draftType: 'submit' });
  };

  render() {
    const {
      isOpenNewAddedRecord,
      renderHeader,
      renderAbnormal,
      controls = [],
      workflow,
      instanceId,
      workId,
      notDialog,
      from,
      appSectionId,
      currentSheetRows,
      hideRecordInfo,
      updateRows,
      isSubList,
      showPrevNext,
      handleAddSheetRow,
      loadRowsWhenChildTableStoreCreated,
      updateWorksheetControls = () => {},
      hideEditingBar,
      workflowStatus,
      hideFormHeader,
      isRelateRecord,
      didMountTimestamp,
      customBtnTriggerCb = () => {},
      worksheetInfo = {},
      printCharge,
      setModalRightComp = () => {},
      onSideVisibleChange,
      disableSideVisibleCache,
      isWorksheetRowLand,
    } = this.props;
    const {
      loading,
      sheetSwitchPermit,
      submitLoading,
      sideWidth,
      dragLeft,
      refreshBtnNeedLoading,
      abnormal,
      appId,
      viewId,
      worksheetId,
      recordId,
      currentIndex,
      recordinfo,
      tempFormData,
      showError,
      formFlag,
      iseditting,
      restoreVisible,
      sideVisible,
      hideRight,
      dragMaskVisible,
      allowExAccountDiscuss,
      exAccountDiscussEnum,
      approved,
      forceShowFullValue,
      widgetStyle,
      relateRecordData,
      payConfig,
      isSettingTempData,
      discussCount,
      formSectionWidth,
      formDidMountFlag,
      editLockedUser,
      isRecordLock,
    } = this.state;
    let { isCharge } = this.props;

    if (_.isUndefined(isCharge) && appId) {
      isCharge = window[`app_${appId}_is_charge`];
    }

    // 关联表格等入口 openRecordInfo 只传 viewId、不传 view 对象，props.view 为空会丢失分组等视图配置；
    // 回退到 getRowDetail 响应里的 view（后端按 viewId 返回，含 navGroup 等分组信息）。
    const view = _.isEmpty(this.props.view) ? recordinfo.view || {} : this.props.view;
    const currentViewId = _.get(view, 'viewId') || viewId;
    const currentDiscussCount =
      this.props.recordId && this.props.recordId !== this.currentPropsRecordId ? 0 : discussCount;

    const isLock = checkRuleLocked(recordinfo.rules, recordinfo.formData, recordId);
    let { width } = this.props;

    if (width > 1600) {
      width = 1600;
    }

    const isSmall = window.innerWidth < 360 + 40;
    const isWorkflow = from === RECORD_INFO_FROM.WORKFLOW;
    const titleControl = _.find(tempFormData, control => control.attribute === 1) || {};
    const showFullValue = _.isNull(forceShowFullValue)
      ? _.get(titleControl, 'advancedSetting.datamask') !== '1'
      : forceShowFullValue;
    const recordTitle =
      this.props.recordTitle ||
      getTitleTextFromControls(tempFormData, undefined, undefined, {
        noMask: showFullValue,
        appId,
      });

    const recordbase = {
      appId: recordinfo?.appId || appId,
      worksheetId,
      appSectionId,
      viewId: currentViewId,
      recordId,
      instanceId,
      workId,
      relationMaster: this.props.relationMaster,
      from,
      notDialog,
      isSubList,
      isCharge,
      isSmall,
      fromIsDraft: from === RECORD_INFO_FROM.DRAFT,
      fromIsWorkflow: from === RECORD_INFO_FROM.WORKFLOW,
      recordTitle,
      editLockedUser,
      allowEdit: this.getAllowEdit(recordinfo) && !editLockedUser,
      roleType: recordinfo.roleType,
      viewType: view.viewType,
    };
    const maskinfo = {
      forceShowFullValue: showFullValue,
      maskPermissions:
        (isCharge || _.get(titleControl, 'advancedSetting.isdecrypt') === '1') &&
        titleControl.value &&
        !showFullValue &&
        !window.shareState.shareId,
      handleUnMask: this.handleUnMask,
    };
    const useWaterMark = !this.hadWaterMark && recordinfo.projectId;
    let Con = useWaterMark ? WaterMark : React.Fragment;

    if (!this.hadWaterMark && loading) {
      return <span />;
    }

    const { hiddenTabs: recordInfoRightHiddenTabs, visible: recordInfoRightVisible } = getRecordInfoRightConfig({
      payConfig,
      isSubList,
      sheetSwitchPermit,
      viewId: currentViewId,
      workflow,
      approved,
      allowExAccountDiscuss,
      isPortal: md.global.Account.isPortal,
      isPublicChatbot: _.get(window, 'shareState.isPublicChatbot'),
    });
    const showRecordInfoRight = !abnormal && recordInfoRightVisible;
    const rightPanelVisible = sideVisible && showRecordInfoRight;
    // 缓存宽度可能来自历史版本，渲染前统一按最小宽度兜底
    const currentSideWidth = Math.max(sideWidth, SIDE_MIN_WIDTH);
    const formWidth = width - (rightPanelVisible ? currentSideWidth : 0) - formSectionWidth;
    const isDraft = from === RECORD_INFO_FROM.DRAFT && !isRelateRecord;
    const hideStep = sheetSwitchPermit?.find(o => o.type === permitList.approveDetailsSwitch)?.displayFlowChart === 1;
    const ignoreLock =
      from === RECORD_INFO_FROM.WORKFLOW ||
      from === RECORD_INFO_FROM.DRAFT ||
      location.href.indexOf('/public/workflow') > -1;
    return (
      <Con {...(useWaterMark ? { projectId: recordinfo.projectId } : {})}>
        <RecordInfoContext.Provider
          value={{
            api: this.getRecordApi,
            iseditting,
            enterEditingMode: () => {
              this.setState({
                iseditting: true,
              });
            },
            updateWorksheetControls: newControls => {
              newControls.forEach(control => {
                try {
                  if (control.type === 34) {
                    this.recordform.current.dataFormat.data.filter(
                      item => item.controlId === control.controlId,
                    )[0].advancedSetting.widths = control.advancedSetting.widths;
                  }
                } catch (err) {
                  console.error(err);
                }
              });
              updateWorksheetControls(newControls);
            },
            recordBaseInfo: recordbase,
            openPreviewAttachments: this.openPreviewAttachments,
          }}
        >
          {this.renderDialogs()}
          {(from !== RECORD_INFO_FROM.WORKFLOW || viewId) && !hideEditingBar && (
            <EditingBar
              didMountTimestamp={didMountTimestamp}
              okDisabled={!iseditting}
              loading={submitLoading}
              style={{ left: formSectionWidth, width: width - formSectionWidth - (sideVisible ? currentSideWidth : 0) }}
              visible={iseditting}
              defaultTop={-50}
              visibleTop={8}
              title={isDraft ? _l('正在修改草稿数据 ···') : _l('正在修改表单数据 ···')}
              saveShortCut
              updateText={_l('保存')}
              onOkMouseDown={() => {
                // hasFocusingRelateRecordTags 点击保存是不是有正在编辑的关联记录卡片字段
                this.hasFocusingRelateRecordTags = !!this.con.querySelector(
                  '.cellRelateRecordTags.cellControlEdittingStatus',
                );
              }}
              onUpdate={() =>
                this.onSubmit(
                  isDraft ? { draftType: 'save', ignoreError: true, ignoreAlert: true, ignoreDialog: true } : undefined,
                )
              }
              onCancel={this.handleCancelChange}
            />
          )}
          {(from !== RECORD_INFO_FROM.WORKFLOW || viewId) && from !== RECORD_INFO_FROM.DRAFT && (
            <EditingBar
              loading={submitLoading}
              style={{ left: formSectionWidth, width: width - formSectionWidth - (sideVisible ? currentSideWidth : 0) }}
              visible={!!restoreVisible}
              defaultTop={-50}
              visibleTop={8}
              title={_l('已恢复到上次中断内容（%0）', window.createTimeSpan(new Date(restoreVisible)))}
              onUpdate={() => {
                if (!this.recordEditLock || this.recordEditLock?.checkAndLock()) {
                  this.setState({ restoreVisible: false, iseditting: true });
                }
              }}
              onCancel={() => {
                removeTempRecordValueFromLocal('recordInfo', viewId + '-' + this.state.recordId);
                this.setState({
                  restoreVisible: false,
                  tempFormData: recordinfo.formData || [],
                  formFlag: Math.random().toString(32),
                });
              }}
            />
          )}
          <div
            className={cx('recordInfoCon flexColumn', { abnormal, isWorkflow: from === RECORD_INFO_FROM.WORKFLOW })}
            data-record-id={recordId}
            data-view-id={viewId}
            ref={con => (this.con = con)}
            // onClick={e => e.stopPropagation()}
          >
            {!(abnormal && !isWorkflow) &&
              !(
                (_.get(window, 'shareState.isPublicView') || _.get(window, 'shareState.isPublicPage')) &&
                _.get(view, 'viewType') === 6 &&
                String(_.get(view, 'childType')) === '1'
              ) && (
                <Header
                  isCharge={isCharge}
                  printCharge={printCharge}
                  recordTitle={recordTitle}
                  worksheetInfo={worksheetInfo}
                  from={from}
                  isRecordLock={isRecordLock}
                  sideBarBtnVisible={recordinfo.resultCode === 1 && showRecordInfoRight}
                  isOpenNewAddedRecord={isOpenNewAddedRecord}
                  allowExAccountDiscuss={allowExAccountDiscuss}
                  exAccountDiscussEnum={exAccountDiscussEnum}
                  payConfig={payConfig}
                  discussCount={currentDiscussCount}
                  approved={approved}
                  loading={loading}
                  view={view}
                  viewId={currentViewId}
                  isDraft={isDraft || this.props.isDraft || get(this.context, 'config.isDraft')}
                  renderHeader={
                    isDraft
                      ? () => (
                          <div className="flex flexRow w100 alignItemsCenter">
                            <div className="flex Font17 bold pLeft15">{_l('编辑草稿')}</div>
                            {!((from !== RECORD_INFO_FROM.WORKFLOW || viewId) && !hideEditingBar && iseditting) && (
                              <Button type="primary" className="mRight12" onClick={this.submitDraft}>
                                {_.get(worksheetInfo, 'advancedSetting.sub') || _l('提交')}
                              </Button>
                            )}
                          </div>
                        )
                      : renderHeader
                  }
                  isSmall={isSmall}
                  sideVisible={sideVisible}
                  sheetSwitchPermit={sheetSwitchPermit}
                  recordbase={recordbase}
                  recordinfo={recordinfo}
                  iseditting={iseditting}
                  showPrevNext={showPrevNext}
                  switchRecord={this.switchRecord}
                  currentSheetRows={currentSheetRows}
                  currentIndex={currentIndex}
                  addRefreshEvents={(key, fn) => {
                    this.refreshEvents[key] = fn;
                  }}
                  onRefresh={this.handleRefresh}
                  onSubmit={this.onSubmit}
                  refreshRotating={refreshBtnNeedLoading}
                  hideRecordInfo={hideRecordInfo}
                  reloadRecord={() => this.handleRefresh({ doNotResetPageIndex: true, reloadDiscuss: false })}
                  onSideIconClick={() => {
                    if (!disableSideVisibleCache) {
                      safeLocalStorageSetItem(
                        from !== RECORD_INFO_FROM.WORKFLOW
                          ? 'recordInfoSideVisible'
                          : 'recordInfoOfWorkflowSideVisible',
                        sideVisible ? '' : 'true',
                      );
                    }

                    onSideVisibleChange?.(!sideVisible);
                    this.setState({ sideVisible: !sideVisible, hideRight: sideVisible });
                  }}
                  onCancel={this.handleCancel}
                  onUpdate={(changedValue, record) => {
                    updateRows([recordId], _.omit(record, ['allowedit', 'allowdelete']), changedValue);
                    let newValue = { ...changedValue };

                    if (_.filter(recordinfo.formData, c => c.type === 34 && changedValue[c.controlId]).length) {
                      newValue = _.omit(record, ['allowedit', 'allowdelete']);
                    }

                    const newFormData = recordinfo.formData.map(c =>
                      _.assign({}, c, {
                        value: !_.isUndefined(newValue[c.controlId]) ? newValue[c.controlId] : c.value,
                      }),
                    );
                    Object.keys(changedValue).forEach(key => {
                      if (_.isFunction(this.refreshEvents[key])) {
                        this.refreshEvents[key]();
                      }
                    });
                    this.setState({
                      formFlag: Math.random().toString(),
                      tempFormData: newFormData,
                      recordinfo: { ...recordinfo, formData: newFormData },
                    });
                  }}
                  onDelete={this.handleDelete}
                  handleAddSheetRow={(row, afterRowId) => {
                    this.loadRecord({ recordId: row.rowid });
                    this.getPayConfig(row.rowid);
                    this.setState({
                      recordId: row.rowid,
                      currentIndex: currentIndex + 1,
                      discussCount: 0,
                    });
                    if (_.isFunction(handleAddSheetRow)) {
                      handleAddSheetRow(row, afterRowId);
                    }
                  }}
                  customBtnTriggerCb={customBtnTriggerCb}
                  updateDiscussCount={count => {
                    if (this.state.discussCount === count) {
                      return;
                    }

                    this.setState({
                      discussCount: count,
                    });
                  }}
                  updateRecordLock={this.updateRecordLock}
                  setModalRightComp={setModalRightComp}
                />
              )}
            <div className="recordBody flex flexRow">
              {submitLoading && <LoadMask />}
              {dragMaskVisible && (
                <DragMask
                  style={
                    formSectionWidth
                      ? {
                          left: formSectionWidth,
                          right: 0,
                          width: 'auto',
                        }
                      : {}
                  }
                  value={dragLeft ? dragLeft - formSectionWidth : 0}
                  min={450}
                  max={width - formSectionWidth - SIDE_MIN_WIDTH}
                  onChange={value => {
                    safeLocalStorageSetItem('RECORD_INFO_SIDE_WIDTH', width - value - formSectionWidth);
                    this.setState({ dragMaskVisible: false, sideWidth: width - value - formSectionWidth });
                  }}
                />
              )}
              <RecordForm
                formDidMountFlag={formDidMountFlag}
                iseditting={iseditting}
                isRecordLock={isRecordLock}
                payConfig={payConfig}
                updatePayConfig={this.getPayConfig}
                ignoreHeader={from === RECORD_INFO_FROM.WORKFLOW && renderHeader && viewId}
                hideFormHeader={hideFormHeader}
                ignoreLock={ignoreLock}
                from={from}
                isDraft={from === RECORD_INFO_FROM.DRAFT || this.props.isDraft || get(this.context, 'config.isDraft')}
                isLock={isLock}
                formWidth={formWidth}
                loading={loading || isSettingTempData}
                recordbase={{ ...recordbase }}
                maskinfo={maskinfo}
                widgetStyle={widgetStyle}
                mountRef={recordform => (this.recordform = recordform)}
                registerCell={({ item, cell }) => (this.cellObjs[item.controlId] = { item, cell })}
                formFlag={formFlag}
                abnormal={abnormal}
                recordinfo={recordinfo}
                formdata={tempFormData}
                controlProps={{
                  recordInfoFrom: from,
                  discussId: this.discussId,
                  isCharge,
                  refreshRecord: () => this.handleRefresh({ reloadDiscuss: false }),
                  addRefreshEvents: (id, fn) => {
                    this.refreshEvents[id] = fn;
                  },
                  updateRelationControls: (controlId, newControls) => {
                    if (!this.recordform?.current) return;
                    this.recordform.current.dataFormat.data = this.recordform.current.dataFormat.data.map(item => {
                      if (item.type === 34 && item.controlId === controlId) {
                        return { ...item, relationControls: newControls };
                      } else {
                        return item;
                      }
                    });
                    this.recordform.current.updateRenderData();
                  },
                  sideVisible,
                  formWidth,
                }}
                worksheetId={worksheetId}
                view={view}
                showError={showError}
                sheetSwitchPermit={sheetSwitchPermit}
                loadRowsWhenChildTableStoreCreated={loadRowsWhenChildTableStoreCreated}
                addRefreshEvents={(key, fn) => {
                  this.refreshEvents[key] = fn;
                }}
                updateRecordDialogOwner={this.updateRecordOwner}
                updateRecordLock={this.updateRecordLock}
                updateRows={updateRows}
                onChange={this.handleFormChange}
                updateRelateRecordTableCount={(controlId, num, { changed } = {}) => {
                  if (!get(this, 'recordform.current')) {
                    return;
                  }

                  updateRows([recordId], { [controlId]: String(num) }, { [controlId]: String(num) });
                  const tempFormData = this.state.tempFormData;

                  if (typeof num === 'number' && num >= 0 && _.get(this, 'recordform.current.dataFormat')) {
                    this.recordform.current.dataFormat.setControlItemValue(controlId, String(num));
                    this.recordform.current.updateRenderData({ noRule: true });
                    this.setState({
                      tempFormData: tempFormData.map(item =>
                        item.controlId === controlId ? { ...item, value: String(num) } : item,
                      ),
                    });
                    if (changed && _.isFunction(this.refreshEvents.loadcustombtns)) {
                      this.refreshEvents.loadcustombtns();
                    }
                  }

                  if (!changed) {
                    return;
                  }

                  tempFormData
                    .filter(c => c.type === 37 && _.includes(c.dataSource, controlId))
                    .forEach(c => {
                      worksheetAjax
                        .getRowDetail({ worksheetId, rowId: recordId, getType: isDraft ? 21 : 1 })
                        .then(data => {
                          const controlValue = safeParse(data.rowData)[c.controlId];
                          const newFormData = tempFormData.map(cc =>
                            cc.controlId === c.controlId ? { ...cc, value: controlValue } : cc,
                          );

                          if (!_.isUndefined(controlValue)) {
                            this.setState({
                              recordinfo: {
                                ...recordinfo,
                                formData: newFormData,
                              },
                              tempFormData: newFormData,
                            });
                            if (this.recordform && this.recordform.current) {
                              this.recordform.current.dataFormat.updateDataSource({
                                controlId: c.controlId,
                                value: controlValue,
                              });
                              this.recordform.current.updateRenderData();
                            }
                          }
                        });
                    });
                  if (_.isFunction(this.refreshEvents.loadcustombtns)) {
                    this.refreshEvents.loadcustombtns();
                  }
                }}
                onSave={this.onSave}
                onCancel={this.handleCancelChange}
                onError={() => {
                  this.setState({ submitLoading: false });
                }}
                currentIndex={currentIndex}
                onRelateRecordsChange={(control, records) => {
                  if (!this.recordform || !this.recordform.current || from !== RECORD_INFO_FROM.DRAFT) {
                    return;
                  }

                  const newRelateRecordData = {
                    ...relateRecordData,
                    [control.controlId]: { ...control, value: records },
                  };
                  this.setState({ relateRecordData: newRelateRecordData });
                }}
                updateWorksheetControls={(needUpdateControls = []) => {
                  updateWorksheetControls(
                    controls.map(c => _.find(needUpdateControls, { controlId: c.controlId }) || c),
                  );
                }}
                renderAbnormal={renderAbnormal}
                onRefresh={this.handleRefresh}
                onUpdateFormSectionWidth={sectionWidth => {
                  this.setState({ formSectionWidth: sectionWidth });
                }}
              />

              {rightPanelVisible && (
                <Drag
                  setRef={drag => (this.drag = drag)}
                  onDrag={() => {
                    let newDragLeft = formWidth;

                    try {
                      newDragLeft =
                        this.drag.getBoundingClientRect().left -
                        this.drag.parentElement.getBoundingClientRect().left -
                        1;
                    } catch (e) {
                      console.log(e);
                    }

                    this.setState({
                      dragMaskVisible: true,
                      dragLeft: newDragLeft,
                    });
                  }}
                  onDBClick={() => {
                    // set min width and save to local storage
                    safeLocalStorageSetItem('RECORD_INFO_SIDE_WIDTH', SIDE_MIN_WIDTH);
                    this.setState({ sideWidth: SIDE_MIN_WIDTH, dragMaskVisible: false });
                  }}
                />
              )}
              {showRecordInfoRight && (sideVisible || typeof hideRight !== 'undefined') && (
                <RecordInfoRight
                  workflowStatus={
                    workflowStatus ||
                    _.get(
                      _.find(tempFormData, c => c.controlId === 'wfstatus'),
                      'value',
                    )
                  }
                  discussCount={currentDiscussCount}
                  isCharge={isCharge}
                  loading={loading}
                  isOpenNewAddedRecord={isOpenNewAddedRecord}
                  allowExAccountDiscuss={allowExAccountDiscuss}
                  exAccountDiscussEnum={exAccountDiscussEnum}
                  hiddenTabs={recordInfoRightHiddenTabs}
                  approved={approved}
                  isHide={hideRight}
                  className={cx({ hide: hideRight })}
                  style={{ width: currentSideWidth }}
                  recordbase={recordbase}
                  workflow={
                    workflow
                      ? React.cloneElement(workflow, {
                          controls: recordinfo.formData,
                          hideStep: hideStep,
                        })
                      : null
                  }
                  approval={
                    <SheetWorkflow
                      projectId={this.props.projectId || recordinfo.projectId}
                      worksheetId={worksheetId}
                      recordId={recordId}
                      isCharge={recordinfo.roleType === 2}
                      isRecordLock={isRecordLock}
                      refreshBtnNeedLoading={refreshBtnNeedLoading}
                      formWidth={formWidth}
                      appId={appId}
                      controls={recordinfo.formData}
                      isWorksheetRowLand={isWorksheetRowLand}
                      isDetailView={notDialog && view.viewType === 6}
                      reloadRecord={() => this.handleRefresh({ doNotResetPageIndex: true, reloadDiscuss: false })}
                      hideStep={hideStep}
                    />
                  }
                  projectId={this.props.projectId || recordinfo.projectId}
                  controls={controls}
                  worksheetOperationLogPermission={worksheetInfo?.worksheetOperationLogPermission}
                  formFlag={formFlag}
                  instanceId={instanceId}
                  workId={workId}
                  formdata={tempFormData.map(o => {
                    if (o.controlId === 'ownerid') {
                      //更新拥有者数据
                      return { ...o, value: recordinfo.ownerAccount && JSON.stringify([recordinfo.ownerAccount]) };
                    } else {
                      return o;
                    }
                  })}
                  updatePayConfig={() => this.getPayConfig(recordId, true)}
                  updateDiscussCount={count => {
                    // 右栏主动刷新计数后同步回父级，折叠侧边栏时继续使用最新数量。
                    if (this.state.discussCount === count) {
                      return;
                    }

                    this.setState({
                      discussCount: count,
                    });
                  }}
                />
              )}
            </div>
          </div>
        </RecordInfoContext.Provider>
      </Con>
    );
  }
}

const RecordInfoWithModal = React.forwardRef(function RecordInfoWithModal(props, ref) {
  const [modal, contextHolder] = Modal.useModal();

  return (
    <React.Fragment>
      {contextHolder}
      <RecordInfo {...props} ref={ref} modal={modal} />
    </React.Fragment>
  );
});

export default withOpeners(RecordInfoWithModal);
