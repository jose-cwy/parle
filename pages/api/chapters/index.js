import { handleChaptersIndex } from '../../../lib/parle/chaptersIndexHandler'

export const config = {
  api: {
    bodyParser: false,
    sizeLimit: '80mb',
  },
}

export default async function handler(req, res) {
  return handleChaptersIndex(req, res)
}
