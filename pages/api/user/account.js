import { handleAccountDelete } from '../../../lib/parle/accountDeleteHandler'

export default async function handler(req, res) {
  return handleAccountDelete(req, res)
}
