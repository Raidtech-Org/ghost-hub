// Errors with an HTTP status, shared by the API routes.

export class HttpError extends Error {
    constructor(status, message) {
        super(message)
        this.status = status
    }
}

// Expected errors keep their status and message; anything else is logged
// and answered with a generic 500.
export function sendError(res, error, fallback) {
    if (error instanceof HttpError) {
        return res.status(error.status).json({ error: error.message })
    }

    console.error(`${fallback}:`, error)
    res.status(500).json({ error: fallback })
}
