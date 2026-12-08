import React, { Component, Fragment } from 'react';
import { connect } from 'react-redux';
import DocumentTitle from 'react-document-title';
import _ from 'lodash';
import { Tooltip } from 'ming-ui/antd-components';
import LoadDiv from 'ming-ui/components/LoadDiv';
import processVersion from '../api/processVersion';
import { usePreviewAttachments } from 'src/components/previewAttachments/previewAttachments';
import { pathCompletion } from 'src/utils/platform/navigation/path';
import { clearSource, getFlowInfo, getProcessById } from '../redux/actions';
import EditFlow from './EditFlow';
import Header from './Header';
import History from './History';
import PreviewAttachmentsContext from './PreviewAttachmentsContext';
import ProcessConfig from './ProcessConfig';
import WorkflowInfo from './WorkflowInfo';

class WorkflowSettings extends Component {
  constructor(props) {
    super(props);
    this.state = {
      tabIndex: 1,
      noAuth: false,
      infoVisible: false,
    };
  }

  componentDidMount() {
    this.checkIsAppAdmin();
    $('html').addClass('AppAdminWorkflowEdit');

    if (this.props.match.params.type) {
      this.setState({ tabIndex: parseInt(this.props.match.params.type) });
    }
  }

  componentWillUnmount() {
    this.props.dispatch(clearSource());
    $('html').removeClass('AppAdminWorkflowEdit');
  }

  /**
   * 检测是否是应用管理员
   */
  checkIsAppAdmin() {
    processVersion.getProcessRole({ relationId: this.props.match.params.flowId }).then(result => {
      if (result) {
        this.props.dispatch(getFlowInfo(this.props.match.params.flowId));
        this.props.dispatch(getProcessById(this.props.match.params.flowId));
      } else {
        this.setState({ noAuth: true });
      }
    });
  }

  /**
   * 后退
   */
  back = () => {
    if (history.length === 1) {
      location.href = pathCompletion('/dashboard');
    } else {
      history.back();
    }
  };

  render() {
    const { tabIndex, noAuth, infoVisible } = this.state;
    const { flowInfo, onBack, match } = this.props;
    const isPlugin = location.pathname.indexOf('/workflowplugin') > -1;

    const INDEX2COMPONENT = {
      1: (
        <EditFlow
          urlParams={match.params}
          isPlugin={isPlugin}
          infoVisible={infoVisible}
          changeFlowInfo={visible => this.setState({ infoVisible: visible })}
        />
      ),
      2: <History isPlugin={isPlugin} />,
      3: <ProcessConfig />,
    };

    if (_.isEmpty(flowInfo) && !noAuth) {
      return <LoadDiv className="mTop15" />;
    }

    // 无权限编辑
    if (noAuth) {
      return (
        <Fragment>
          <div className="workflowSettings flexColumn h100">
            <div className="workflowSettingsHeader flexRow">
              <Tooltip title={_l('返回')} placement="bottomRight">
                <div className="workflowReturn" onClick={this.back}>
                  <i className="icon-backspace" />
                </div>
              </Tooltip>
            </div>
            <div className="flowEmptyWrap flex">
              <div className="flowEmptyPic flowEmptyPic-lock" />
              <div className="textSecondary Font14 mTop20">{_l('您无权访问或已删除')}</div>
            </div>
          </div>
          <DocumentTitle title={_l('您无权访问或已删除')} />
        </Fragment>
      );
    }

    // 流程不存在或已删除
    if (!flowInfo.id) {
      return (
        <div className="workflowSettings flexColumn h100">
          <div className="workflowSettingsHeader flexRow">
            <Tooltip title={_l('返回')} placement="bottomRight">
              <div className="workflowReturn" onClick={this.back}>
                <i className="icon-backspace" />
              </div>
            </Tooltip>
          </div>
          <div className="flowEmptyWrap flex">
            <div className="flowEmptyPic flowEmptyPic-del" />
            <div className="textSecondary Font14 mTop20">{_l('工作流已删除')}</div>
          </div>
        </div>
      );
    }

    return (
      <div className="workflowSettings flexColumn h100">
        <DocumentTitle title={`${flowInfo.name} - ${isPlugin ? _l('工作流插件') : _l('工作流')}`} />
        <Header
          tabIndex={tabIndex}
          switchTabs={tabIndex => this.setState({ tabIndex, infoVisible: false })}
          onBack={onBack}
          isPlugin={isPlugin}
          isAIActions={flowInfo.moduleType === 1}
          openFlowInfo={() => this.setState({ infoVisible: true })}
        />
        {INDEX2COMPONENT[tabIndex]}
        {!flowInfo.parentId && (
          <WorkflowInfo
            visible={infoVisible}
            isPlugin={isPlugin}
            onClose={() => this.setState({ infoVisible: false })}
          />
        )}
      </div>
    );
  }
}

const ConnectedWorkflowSettings = connect(state => state.workflow)(WorkflowSettings);

export default function WorkflowSettingsWithPreviewAttachments(props) {
  const { open: openPreviewAttachments, holder: previewAttachmentsHolder } = usePreviewAttachments();

  return (
    <PreviewAttachmentsContext.Provider value={openPreviewAttachments}>
      {previewAttachmentsHolder}
      <ConnectedWorkflowSettings {...props} />
    </PreviewAttachmentsContext.Provider>
  );
}
