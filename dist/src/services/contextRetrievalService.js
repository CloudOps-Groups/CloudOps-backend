"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.retrieveContext = retrieveContext;
const contextService_1 = require("./contextService");
const contextEmbeddingService_1 = require("./contextEmbeddingService");
const modelTokenService_1 = require("./modelTokenService");
async function retrieveContext(userId, chatId, query, limit = 5) {
    const geminiApiKey = await (0, modelTokenService_1.getModelToken)(userId, "gemini");
    if (!geminiApiKey) {
        console.log("CONTEXT: No Gemini API key");
        return [];
    }
    const embedding = await (0, contextEmbeddingService_1.generateContextEmbedding)(query, geminiApiKey);
    console.log("CONTEXT: Embedding generated:", embedding.length);
    const results = await (0, contextService_1.searchContext)(userId, chatId, embedding, limit);
    console.log("CONTEXT: Retrieved results:", results);
    return results;
}
