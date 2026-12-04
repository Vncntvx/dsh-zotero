import { IconSearchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { errorSummaryOf, resultTextOf } from '../../sources/presenters.js'
import { RawTextFallback, RunningNotice, ZoteroToolRow } from './ZoteroToolRow.tsx'

type Props = PropsRuntime<'tool.call.toolview', 'zotero_research'> & PropsLocale<'zotero'>
const icon = <IconSearchOutlineRegular size={14} />

export function ResearchToolView({ block, toolName, useDisclosure, inspect, t }: Props) {
  const text = resultTextOf(block) ?? ''
  return (
    <ZoteroToolRow
      block={block}
      toolName={toolName}
      useDisclosure={useDisclosure}
      inspect={inspect}
      t={t}
      icon={icon}
      title={t('researchArtifacts')}
      summary={t('researchArtifacts')}
      errorSummary={errorSummaryOf(block, text)}
    >
      {({ isRunning }) =>
        isRunning ? (
          <RunningNotice text={t('libraryLoading')} />
        ) : (
          <RawTextFallback text={text} copyLabel={t('copy')} copiedLabel={t('copied')} />
        )
      }
    </ZoteroToolRow>
  )
}
