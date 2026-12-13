#!/usr/bin/env node
/**
 * Freeze P2.1 baseline identifiers. No provider calls. Does not edit prompts.
 */
const { writeFreezeArtifacts } = require('../lib/parle/eval/p21/freeze')

const result = writeFreezeArtifacts()
process.stdout.write(
  JSON.stringify(
    {
      outDir: result.outDir,
      freezeId: result.manifest.freezeId,
      combinedPromptHash: result.manifest.prompts.combined,
      datasetHash: result.manifest.datasetHash,
      bases: result.manifest.coverage.baseCount,
      cells: result.cellCount,
      applicable: result.manifest.coverage.applicableCells,
      model: result.manifest.model.requested,
      temperature: result.manifest.parameters.streamTemperature,
    },
    null,
    2,
  ) + '\n',
)
