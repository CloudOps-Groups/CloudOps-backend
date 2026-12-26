"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createMessageContext = createMessageContext;
const contextService_1 = require("./contextService");
const contextEmbeddingService_1 = require("./contextEmbeddingService");
const modelTokenService_1 = require("./modelTokenService");
async function createMessageContext(userId, chatId, messageId, content) {
    const geminiApiKey = await (0, modelTokenService_1.getModelToken)(userId, "gemini");
    if (!geminiApiKey) {
        throw new Error("Gemini API key is required for context embeddings");
    }
    const embedding = await (0, contextEmbeddingService_1.generateContextEmbedding)(content, geminiApiKey);
    return (0, contextService_1.saveContextChunk)(userId, chatId, "message", messageId, content, embedding);
}
